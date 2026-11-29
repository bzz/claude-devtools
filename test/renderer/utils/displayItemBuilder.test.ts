import { describe, expect, it } from 'vitest';
import { parseJsonlLine } from '../../../src/main/utils/jsonl';
import { buildDisplayItemsFromMessages } from '../../../src/renderer/utils/displayItemBuilder';
import type { ParsedMessage } from '../../../src/main/types/messages';

let messageCounter = 0;

/**
 * Helper to create a minimal ParsedMessage for testing.
 */
function makeMessage(
  overrides: Partial<ParsedMessage> & Pick<ParsedMessage, 'type' | 'content'>
): ParsedMessage {
  return {
    uuid: `test-${++messageCounter}`,
    parentUuid: null,
    timestamp: new Date('2025-01-01T00:00:00Z'),
    isMeta: false,
    isSidechain: false,
    toolCalls: [],
    toolResults: [],
    ...overrides,
  } as ParsedMessage;
}

describe('buildDisplayItemsFromMessages', () => {
  it('renders a parsed queued command between the surrounding subagent events', () => {
    const queued = parseJsonlLine(
      JSON.stringify({
        type: 'attachment',
        uuid: 'queued-1',
        parentUuid: 'before',
        timestamp: '2025-01-01T00:00:01Z',
        isSidechain: true,
        agentId: 'agent-1',
        attachment: {
          type: 'queued_command',
          prompt: 'Address this first',
          isMeta: true,
        },
        rendered: [{ content: '<system-reminder>Address this first</system-reminder>' }],
      })
    );
    if (!queued) throw new Error('Expected queued command');

    const before = makeMessage({
      type: 'assistant',
      content: [{ type: 'text', text: 'Before' }],
      timestamp: new Date('2025-01-01T00:00:00Z'),
    });
    const after = makeMessage({
      type: 'assistant',
      content: [{ type: 'text', text: 'After' }],
      timestamp: new Date('2025-01-01T00:00:02Z'),
    });
    const items = buildDisplayItemsFromMessages([before, queued, after], []);
    expect(items.map((item) => item.type)).toEqual(['output', 'teammate_message', 'output']);
    expect(items[1]).toMatchObject({
      teammateMessage: {
        teammateId: 'coordinator',
        content: 'Address this first',
        timestamp: new Date('2025-01-01T00:00:01Z'),
        isQueuedCommand: true,
      },
    });
  });

  describe('subagent tool results with isMeta=false', () => {
    it('should collect tool results from user messages without isMeta field', () => {
      // Simulates real subagent JSONL where user messages with tool_result
      // blocks have isMeta absent (defaults to false after parsing).
      const toolUseId = 'toolu_test123';

      const assistantMsg = makeMessage({
        uuid: 'assistant-1',
        type: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: toolUseId,
            name: 'Bash',
            input: { command: 'echo hello' },
          },
        ],
        timestamp: new Date('2025-01-01T00:00:00Z'),
      });

      // This is the key scenario: user message with tool_result but isMeta: false
      // (simulating subagent JSONL where isMeta field is absent)
      const toolResultMsg = makeMessage({
        uuid: 'user-result-1',
        type: 'user',
        isMeta: false,
        content: [
          {
            type: 'tool_result',
            tool_use_id: toolUseId,
            content: 'hello\n',
            is_error: false,
          },
        ],
        toolResults: [
          {
            toolUseId: toolUseId,
            content: 'hello\n',
            isError: false,
          },
        ],
        timestamp: new Date('2025-01-01T00:00:01Z'),
      });

      const items = buildDisplayItemsFromMessages([assistantMsg, toolResultMsg], []);

      const toolItems = items.filter((item) => item.type === 'tool');
      expect(toolItems).toHaveLength(1);

      const tool = toolItems[0];
      if (tool.type !== 'tool') throw new Error('Expected tool item');

      // The critical assertion: result must be present, not orphaned
      expect(tool.tool.isOrphaned).toBe(false);
      expect(tool.tool.result).toBeDefined();
      expect(tool.tool.result?.content).toBe('hello\n');
      expect(tool.tool.name).toBe('Bash');
    });

    it('should still render subagent_input for plain text user messages without tool results', () => {
      const userMsg = makeMessage({
        uuid: 'user-input-1',
        type: 'user',
        isMeta: false,
        content: 'Please run the tests',
        toolResults: [],
        timestamp: new Date('2025-01-01T00:00:00Z'),
      });

      const items = buildDisplayItemsFromMessages([userMsg], []);

      const inputItems = items.filter((item) => item.type === 'subagent_input');
      expect(inputItems).toHaveLength(1);
      if (inputItems[0].type !== 'subagent_input') throw new Error('Expected subagent_input');
      expect(inputItems[0].content).toBe('Please run the tests');
    });
  });
});

import { MarkdownView, moment } from 'obsidian';

if (typeof (global as any).window === 'undefined') {
	(global as any).window = global;
}
import { parseTaskInput } from '../src/parser';
import { DailyNoteManager } from '../src/daily-note-manager';
import { RecurringBlueprint, RecurringManager, formatCursiveTask } from '../src/recurring-manager';
import { isRecurrenceDue, parseRecurrenceFromText } from '../src/recurrence-parser';
import { TaskAstParser } from '../src/task-ast';
import { applyTimeToMovedTask } from '../src/move-modal';
import { DailyNoteTasksSettingTab } from '../src/settings';
import { DEFAULT_SETTINGS } from '../src/types';
import { getVaultNoteSuggestions } from '../src/editor-extensions';
import { NotificationService } from '../src/notification-service';

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string, details?: string) {
	if (condition) {
		passed++;
		console.log(`  PASS: ${testName}`);
	} else {
		failed++;
		console.error(`  FAIL: ${testName}${details ? ` -> ${details}` : ''}`);
	}
}

function assertEqual<T>(actual: T, expected: T, testName: string) {
	const match = JSON.stringify(actual) === JSON.stringify(expected);
	assert(match, testName, `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

console.log('\n=== RUNNING DAILY NOTE TASKS STRESS TEST SUITE ===\n');

const templateHeaders = [
	'Written plan',
	'Todos',
	'2 minute stuff',
	'20 minute stuff',
	'Generic checkboxes',
	'Memos',
	'Review',
	'Overall plan',
];

// ----------------------------------------------------
// 1. Target Note ('/note') Tests
// ----------------------------------------------------
console.log('--- 1. Target Note ("/note") Tests ---');

// Test 1.1: Target note with custom header
{
	const r = parseTaskInput('Buy apples and bananas /groceries @Produce', templateHeaders);
	assertEqual(r.targetNote, 'groceries', 'target note: extracted /groceries');
	assertEqual(r.header, 'Produce', 'target note: extracted @Produce');
	assertEqual(r.cleanText, 'Buy apples and bananas', 'target note: cleanText is clean');
}

// Test 1.2: Target note without @header (defaults to ## Todos)
{
	const r = parseTaskInput('Milk and eggs /groceries', templateHeaders);
	assertEqual(r.targetNote, 'groceries', 'target note: extracted /groceries');
	assertEqual(r.header, 'Todos', 'target note: defaulted header to Todos');
	assertEqual(r.cleanText, 'Milk and eggs', 'target note: cleanText is Milk and eggs');
}

// Test 1.3: Quoted target note with spaces
{
	const r = parseTaskInput('Finish slides /"Project Apollo" @Work tod 14:00', templateHeaders);
	assertEqual(r.targetNote, 'Project Apollo', 'target note: extracted quoted /"Project Apollo"');
	assertEqual(r.header, 'Work', 'target note: extracted @Work');
	assertEqual(r.finalTaskText, 'Finish slides 14:00', 'target note: finalTaskText preserves time');
	assertEqual(r.date?.format('YYYY-MM-DD'), moment().format('YYYY-MM-DD'), 'target note: date is today');
}

// Test 1.4: Quoted target note with spaces and emoji header
{
	const r = parseTaskInput('Fix critical bug /"Obsidian plugin development with agents" @"⚓ Anchor"', templateHeaders);
	assertEqual(r.targetNote, 'Obsidian plugin development with agents', 'target note: extracted quoted note with spaces');
	assertEqual(r.header, '⚓ Anchor', 'target note: extracted quoted header with emoji and spaces');
	assertEqual(r.cleanText, 'Fix critical bug', 'target note: cleanText is clean');
}

// Test 1.5: Target note with quoted multi-word header
{
	const r = parseTaskInput('Milk /Groceries @"Non food items"', templateHeaders);
	assertEqual(r.targetNote, 'Groceries', 'target note: extracted /Groceries');
	assertEqual(r.header, 'Non food items', 'target note: extracted @"Non food items"');
	assertEqual(r.cleanText, 'Milk', 'target note: cleanText does not contain header text');
}

// Test 1.6: Dynamic note headers (unquoted header with spaces matched against note headers)
{
	const groceriesHeaders = ['Non food items', 'Fruits & Vegetables', 'Dairy', ...templateHeaders];
	const r = parseTaskInput('/Groceries @Non food items Buy butter', groceriesHeaders);
	assertEqual(r.targetNote, 'Groceries', 'target note: extracted /Groceries');
	assertEqual(r.header, 'Non food items', 'target note: matched unquoted @Non food items from note headers');
	assertEqual(r.cleanText, 'Buy butter', 'target note: cleanText is solely the task text');
}

// Test 1.7: Target note recency sorting & alphabetical fallback
{
	const recents = ['Groceries', 'NonExistentNote', 'Projects'];
	const files = [
		{ basename: 'Work', path: 'Work.md' },
		{ basename: 'Groceries', path: 'Groceries.md' },
		{ basename: 'Archive', path: 'Archive.md' },
		{ basename: 'Projects', path: 'Projects.md' },
		{ basename: 'Books', path: 'Books.md' },
	];
	const mockApp = {
		vault: {
			getMarkdownFiles: () => files as any,
		},
		workspace: {
			getActiveFile: () => null,
		},
	} as any;

	const result = getVaultNoteSuggestions(mockApp, recents);

	// Verify order without active note:
	assertEqual(result[0].name, 'Groceries', 'note sort: 1st is most recent (Groceries)');
	assertEqual(result[0].isRecent, true, 'note sort: 1st is marked isRecent');
	assertEqual(result[1].name, 'Projects', 'note sort: 2nd is 2nd recent (Projects)');
	assertEqual(result[1].isRecent, true, 'note sort: 2nd is marked isRecent');
	assert(!result.some((r) => r.name === 'NonExistentNote'), 'note sort: pruned deleted note from recents');
	assertEqual(result[2].name, 'Archive', 'note sort: remaining notes sorted A-Z (Archive)');
	assertEqual(result[2].isRecent, false, 'note sort: remaining notes isRecent is false');
	assertEqual(result[3].name, 'Books', 'note sort: remaining notes sorted A-Z (Books)');
	assertEqual(result[4].name, 'Work', 'note sort: remaining notes sorted A-Z (Work)');

	// Verify order WITH active note: active note tab MUST be 1st suggestion
	const activeMockApp = {
		vault: {
			getMarkdownFiles: () => files as any,
		},
		workspace: {
			getActiveFile: () => ({ basename: 'Work', path: 'Work.md' }),
		},
	} as any;

	const activeResult = getVaultNoteSuggestions(activeMockApp, recents);
	assertEqual(activeResult[0].name, 'Work', 'note sort active: 1st is current open note tab (Work)');
	assertEqual(activeResult[0].isActive, true, 'note sort active: 1st is marked isActive');
	assertEqual(activeResult[1].name, 'Groceries', 'note sort active: 2nd is most recent (Groceries)');
	assertEqual(activeResult[1].isRecent, true, 'note sort active: 2nd is marked isRecent');
	assertEqual(activeResult[2].name, 'Projects', 'note sort active: 3rd is 2nd recent (Projects)');
	assertEqual(activeResult[2].isRecent, true, 'note sort active: 3rd is marked isRecent');
	assertEqual(activeResult[3].name, 'Archive', 'note sort active: remaining notes sorted A-Z (Archive)');
	assertEqual(activeResult[4].name, 'Books', 'note sort active: remaining notes sorted A-Z (Books)');
}

// ----------------------------------------------------
// 2. NLP Parser & Bug Fix Tests
// ----------------------------------------------------
console.log('\n--- 2. NLP Parser & Bug Fix Tests ---');

// Test 2.1: BUG FIX for "#mobile @20 minute stuff "
{
	const r = parseTaskInput('#mobile @20 minute stuff ', templateHeaders);
	assertEqual(r.header, '20 minute stuff', 'bugfix 20min: matched header @20 minute stuff');
	assert(!r.hasTime, 'bugfix 20min: did NOT falsely parse "20 minute" as a time of day');
	assert(r.timeStr === null, 'bugfix 20min: timeStr is null');
	assertEqual(r.cleanText, '#mobile', 'bugfix 20min: cleanText is #mobile');
}

// Test 2.2: Natural time placement
{
	const r = parseTaskInput('Meeting at 14:00 with team tod @Todos', templateHeaders);
	assertEqual(r.header, 'Todos', 'natural time: header is Todos');
	assertEqual(r.finalTaskText, 'Meeting at 14:00 with team', 'natural time: preserved "at 14:00" in sentence flow');

	const r2 = parseTaskInput('14:00 Team sync tod @Todos', templateHeaders);
	assertEqual(r2.finalTaskText, '14:00 Team sync', 'natural time: preserved prefix time');
}

// Test 2.3: Year differentiation (Jan 3 2027 vs Jan 3 2028)
{
	const r2027 = parseTaskInput('Conference Jan 3 2027 @Todos', templateHeaders);
	const r2028 = parseTaskInput('Conference Jan 3 2028 @Todos', templateHeaders);
	assertEqual(r2027.date?.format('YYYY-MM-DD'), '2027-01-03', 'year: parsed 2027 correctly');
	assertEqual(r2028.date?.format('YYYY-MM-DD'), '2028-01-03', 'year: parsed 2028 correctly');
	assert(r2027.date?.year() !== r2028.date?.year(), 'year: differentiated years');
}

// Test 2.4: 'tod' shortcut
{
	const r = parseTaskInput('Buy milk tod @Todos', templateHeaders);
	assert(r.date !== null, 'tod: date recognized');
	assertEqual(r.date?.format('YYYY-MM-DD'), moment().format('YYYY-MM-DD'), 'tod: resolves to today');
	assertEqual(r.header, 'Todos', 'tod: header matches Todos');
	assertEqual(r.cleanText, 'Buy milk', 'tod: cleanText has date and @header stripped');
}

// Test 2.5: 'today' and 'tomorrow' natural words
{
	const r = parseTaskInput('Inspect apartments today @2 minute stuff', templateHeaders);
	assertEqual(r.date?.format('YYYY-MM-DD'), moment().format('YYYY-MM-DD'), 'today: resolves to today');
	assertEqual(r.header, '2 minute stuff', 'today: matches 2 minute stuff');

	const r2 = parseTaskInput('Clean room tomorrow @Written plan', templateHeaders);
	assertEqual(r2.date?.format('YYYY-MM-DD'), moment().add(1, 'day').format('YYYY-MM-DD'), 'tomorrow: resolves to tomorrow');
	assertEqual(r2.cleanText, 'Clean room', 'tomorrow: clean text');
}

// Test 2.6: Date mention inside topic name vs action date
{
	const r = parseTaskInput('Discuss Nov 15 release tod @Todos', templateHeaders);
	assertEqual(r.date?.format('YYYY-MM-DD'), moment().format('YYYY-MM-DD'), 'multi-dates: action date "tod" prioritized over topic date "Nov 15"');
	assertEqual(r.cleanText, 'Discuss Nov 15 release', 'multi-dates: topic preserved in task description');
}

// Test 2.7: Punctuation attached to @section
{
	const r = parseTaskInput('Important meeting @Todos: urgent stuff tod', templateHeaders);
	assertEqual(r.header, 'Todos', 'punct: stripped trailing colon from @Todos:');
	assertEqual(r.cleanText, 'Important meeting urgent stuff', 'punct: clean text');
}

// Test 2.8: Native #tags preserved
{
	const r = parseTaskInput('*Check rental housing listings* #mobile tod @2 minute stuff', templateHeaders);
	assertEqual(r.header, '2 minute stuff', 'tags: matches multi-word section');
	assert(r.cleanText.includes('#mobile'), 'tags: preserves #mobile in cleanText');
	assertEqual(r.cleanText, '*Check rental housing listings* #mobile', 'tags: exact cleanText');
}

// ----------------------------------------------------
// 3. NLP Recurrence ("every X Y") Tests
// ----------------------------------------------------
console.log('\n--- 3. NLP Recurrence ("every X Y") Tests ---');

// Test 3.1: Recurrence at START of input (Bugfix: did not swallow task text!)
{
	const r = parseTaskInput('every month on the 1st yay first day thing @Written plan', templateHeaders);
	assert(r.recurrence !== null, 'rec start: recurrence parsed');
	assertEqual(r.recurrence?.unit, 'month', 'rec start: unit is month');
	assertEqual(r.recurrence?.dayOfMonth, 1, 'rec start: day of month is 1');
	assertEqual(r.cleanText, 'yay first day thing', 'rec start: cleanText does NOT include recurrence');
	assertEqual(r.header, 'Written plan', 'rec start: header matches Written plan');
}

// Test 3.2: Recurrence at END of input
{
	const r = parseTaskInput('yay first day thing every month on the 1st @Written plan', templateHeaders);
	assert(r.recurrence !== null, 'rec end: recurrence parsed');
	assertEqual(r.recurrence?.unit, 'month', 'rec end: unit is month');
	assertEqual(r.recurrence?.dayOfMonth, 1, 'rec end: day of month is 1');
	assertEqual(r.cleanText, 'yay first day thing', 'rec end: cleanText matches');
}

// Test 3.3: every 2 days
{
	const r = parseTaskInput('Water the plants every 2 days @Written plan', templateHeaders);
	assert(r.recurrence !== null, 'recurrence: parsed recurrence rule');
	assertEqual(r.recurrence?.interval, 2, 'recurrence: interval is 2');
	assertEqual(r.recurrence?.unit, 'day', 'recurrence: unit is day');
	assertEqual(r.cleanText, 'Water the plants', 'recurrence: cleanText stripped recurrence words');
	assertEqual(r.header, 'Written plan', 'recurrence: header is Written plan');
}

// Test 3.4: every weekday
{
	const r = parseTaskInput('Check support emails every weekday @Todos', templateHeaders);
	assert(r.recurrence !== null, 'recurrence: parsed every weekday');
	assertEqual(r.recurrence?.unit, 'week', 'recurrence: unit is week');
	assertEqual(r.recurrence?.daysOfWeek, [1, 2, 3, 4, 5], 'recurrence: daysOfWeek is Mon-Fri');
	assertEqual(r.cleanText, 'Check support emails', 'recurrence: cleanText stripped recurrence');
}

// Test 3.5: every 3 weeks on friday
{
	const r = parseTaskInput('Sprint review every 3 weeks on friday @Review', templateHeaders);
	assert(r.recurrence !== null, 'recurrence: parsed every 3 weeks on friday');
	assertEqual(r.recurrence?.interval, 3, 'recurrence: interval is 3');
	assertEqual(r.recurrence?.unit, 'week', 'recurrence: unit is week');
	assertEqual(r.recurrence?.daysOfWeek, [5], 'recurrence: day is Friday (5)');
	assertEqual(r.cleanText, 'Sprint review', 'recurrence: cleanText is clean');
}

// Test 3.6: Cursive formatting
{
	assertEqual(formatCursiveTask('Daily journal'), '*Daily journal*', 'cursive: wraps normal text');
	assertEqual(formatCursiveTask('*Already italic*'), '*Already italic*', 'cursive: keeps existing italics');
	assertEqual(
		formatCursiveTask('Check rental housing listings #mobile'),
		'*Check rental housing listings* #mobile',
		'cursive: places trailing tags outside asterisks'
	);
}

// ----------------------------------------------------
// 4. Move Task Timestamp Application Tests
// ----------------------------------------------------
console.log('\n--- 4. Move Task Timestamp Application Tests ---');

// Test 4.1: Apply time to task without previous timestamp
{
	const original = '- [ ] Buy groceries\n    - Milk\n    - Eggs';
	const updated = applyTimeToMovedTask(original, '14:00', 'prefix');
	const lines = updated.split('\n');
	assertEqual(lines[0], '- [ ] 14:00 Buy groceries', 'move time: prefixed timestamp into first line');
	assertEqual(lines[1], '    - Milk', 'move time: preserved child bullet 1');
	assertEqual(lines[2], '    - Eggs', 'move time: preserved child bullet 2');
}

// Test 4.2: Replace old timestamp on moved task
{
	const original = '- [ ] 09:30 Team sync';
	const updated = applyTimeToMovedTask(original, '15:00', 'prefix');
	assertEqual(updated, '- [ ] 15:00 Team sync', 'move time: replaced old timestamp');
}

// ----------------------------------------------------
// 5. Daily Note Header Insertion Stress Tests
// ----------------------------------------------------
console.log('\n--- 5. Daily Note Header Insertion Stress Tests ---');

const mockApp: any = { vault: { process: async () => {}, getMarkdownFiles: () => [] } };
const manager = new DailyNoteManager(mockApp);

// Test 5.1: Sub-heading boundary (H3 with H4 subheadings)
{
	const note = `### Todos\n- [ ] Existing direct todo\n\n#### Written plan\n- [ ] Plan item 1\n\n##### 2 minute stuff\n- [ ] Daily journal\n`;
	const res = manager.insertTaskUnderHeader(note, 'Todos', 'New direct todo');
	const lines = res.content.split('\n');
	const newIdx = lines.findIndex((l) => l.includes('New direct todo'));
	const writtenPlanIdx = lines.findIndex((l) => l.includes('#### Written plan'));
	const existingIdx = lines.findIndex((l) => l.includes('Existing direct todo'));

	assert(newIdx > existingIdx, 'sub-heading boundary: inserted after existing direct todo');
	assert(newIdx < writtenPlanIdx, 'sub-heading boundary: inserted BEFORE #### Written plan');
}

// Test 5.2: Substring collision (Overall plan vs Written plan)
{
	const note = `### Overall plan\n- [ ] Strategy\n\n#### Written plan\n- [ ] Daily action\n`;
	const res = manager.insertTaskUnderHeader(note, 'Written plan', 'New written task');
	const lines = res.content.split('\n');
	const newIdx = lines.findIndex((l) => l.includes('New written task'));
	const writtenPlanIdx = lines.findIndex((l) => l.includes('#### Written plan'));
	const overallPlanIdx = lines.findIndex((l) => l.includes('### Overall plan'));

	assert(newIdx > writtenPlanIdx, 'exact match: inserted after #### Written plan');
	assert(writtenPlanIdx > overallPlanIdx, 'exact match: did not mistake Overall plan for Written plan');
}

// Test 5.3: Custom note target insertion under ## Todos
{
	const note = `# Groceries List\nSome intro text\n`;
	const res = manager.insertTaskUnderHeader(note, 'Todos', 'Buy apples');
	assert(res.content.includes('## Todos'), 'custom note: created ## Todos header');
	assert(res.content.includes('- [ ] Buy apples'), 'custom note: appended Buy apples');
}

// Test 5.4: Custom newHeaderLevel (e.g. 3 -> ###, 4 -> ####)
{
	const note = `# My Project\nSome notes\n`;
	const resH3 = manager.insertTaskUnderHeader(note, 'Next Actions', 'Call Alice', 3);
	assert(resH3.content.includes('### Next Actions'), 'custom header level: created ### Next Actions for level 3');
	assert(resH3.content.includes('- [ ] Call Alice'), 'custom header level: inserted task under ###');

	const resH4 = manager.insertTaskUnderHeader(note, 'Deep Work', 'Write specs', 4);
	assert(resH4.content.includes('#### Deep Work'), 'custom header level: created #### Deep Work for level 4');
}

// Test 5.5: addCodeBlock = true inserts code block button beneath new header
{
	const note = `# My Project\n`;
	const res = manager.insertTaskUnderHeader(note, 'Action items', 'First task', 2, true);
	assert(
		res.content.includes('## Action items\n```task-add\n```\n- [ ] First task'),
		'code block button: added task-add block under new header and above task'
	);
	const lines = res.content.split('\n');
	assertEqual(
		lines[res.insertedLine],
		'- [ ] First task',
		'code block button: insertedLine points accurately to task bullet'
	);
}

// ----------------------------------------------------
// 6. Task AST Caret & Blank Line Tests
// ----------------------------------------------------
console.log('\n--- 6. Task AST Caret & Blank Line Tests ---');

function createMockEditor(lines: string[]) {
	let cursor = { line: 0, ch: 0 };
	return {
		getCursor: () => cursor,
		setCursor: (l: number, c = 0) => (cursor = { line: l, ch: c }),
		getLine: (idx: number) => lines[idx] || '',
		lineCount: () => lines.length,
	} as any;
}

const astParser = new TaskAstParser({
	metadataCache: {
		getFileCache: () => ({
			listItems: [
				{ position: { start: { line: 1, col: 0, offset: 0 }, end: { line: 1, col: 10, offset: 10 } } },
				{ position: { start: { line: 2, col: 4, offset: 15 }, end: { line: 2, col: 20, offset: 31 } } },
				{ position: { start: { line: 4, col: 4, offset: 35 }, end: { line: 4, col: 20, offset: 51 } } },
			],
			headings: [
				{ heading: '#### Written plan', level: 4, position: { start: { line: 0, col: 0, offset: 0 } } },
			],
		}),
	},
} as any);

// Test 6.1: Task item with blank line between indented sub-notes
{
	const lines = [
		'#### Written plan',
		'- [ ] Project kickoff',
		'    - Sub item 1',
		'    ',
		'    - Sub item 2 after empty line',
		'- [ ] Sibling task',
	];
	const editor = createMockEditor(lines);
	editor.setCursor(1, 4);

	const block = astParser.extractTaskAtCursor(editor, {} as any);
	assert(block !== null, 'ast: extracted block');
	assertEqual(block?.startLine, 1, 'ast: startLine is 1');
	assertEqual(block?.endLine, 4, 'ast: endLine encompasses blank line and sub-item 2');
	assert(!block?.fullText.includes('Sibling task'), 'ast: stopped before sibling task');
	assertEqual(block?.headerName, 'Written plan', 'ast: detected preceding header Written plan');
}

// ----------------------------------------------------
// 7. Open Note & Highlight Task Tests
// ----------------------------------------------------
console.log('\n--- 7. Open Note & Highlight Task Tests ---');

{
	let selectedRange: any = null;
	let scrolledRange: any = null;
	let activeLeafFocused = false;

	const mockLines = [
		'# Daily Note',
		'### Todos',
		'- [ ] First task',
		'- [ ] Target task to highlight',
		'- [ ] Third task',
	];

	const mockEditor = {
		lineCount: () => mockLines.length,
		getLine: (i: number) => mockLines[i] || '',
		setSelection: (from: any, to: any) => {
			selectedRange = { from, to };
		},
		scrollIntoView: (range: any, center?: boolean) => {
			scrolledRange = { range, center };
		},
	};

	const mockContainerEl = {
		querySelector: () => ({
			classList: {
				add: () => {},
				remove: () => {},
			},
		}),
	};

	const mockView = {
		file: { path: 'Daily/2026-11-12.md' },
		editor: mockEditor,
		containerEl: mockContainerEl,
	};
	// Prototype setup for instanceof MarkdownView
	Object.setPrototypeOf(mockView, MarkdownView.prototype);

	const mockLeaf = {
		view: mockView,
		openFile: async () => {},
	};

	const mockAppWithLeaf: any = {
		vault: { process: async () => {}, getMarkdownFiles: () => [] },
		workspace: {
			getLeavesOfType: () => [mockLeaf],
			getLeaf: () => mockLeaf,
			setActiveLeaf: (_l: any, _opts: any) => {
				activeLeafFocused = true;
			},
		},
	};

	const mgr = new DailyNoteManager(mockAppWithLeaf);
	await mgr.openAndHighlightTask(
		{ path: 'Daily/2026-11-12.md' } as any,
		3,
		'Target task to highlight'
	);

	assert(activeLeafFocused, 'openAndHighlight: active leaf set and focused');
	assert(selectedRange !== null, 'openAndHighlight: setSelection called');
	assertEqual(selectedRange?.from.line, 3, 'openAndHighlight: selection starts at line 3');
	assertEqual(selectedRange?.from.ch, 0, 'openAndHighlight: selection starts at ch 0');
	assertEqual(
		selectedRange?.to.ch,
		mockLines[3].length,
		'openAndHighlight: selection spans entire line'
	);
	assert(scrolledRange !== null, 'openAndHighlight: scrollIntoView called');
	assertEqual(scrolledRange?.center, true, 'openAndHighlight: centered in viewport');
}

// Test 7.2: Open in new tab with swapToNewTab = true
{
	let getLeafArg = '';
	let openFileOptions: any = null;
	let activeLeafFocused = false;

	const mockLeaf: any = {
		view: Object.setPrototypeOf(
			{
				editor: {
					lineCount: () => 1,
					getLine: () => 'Task line',
					setSelection: () => {},
					scrollIntoView: () => {},
				},
				containerEl: { querySelector: () => null },
			},
			MarkdownView.prototype
		),
		openFile: async (_f: any, opts: any) => {
			openFileOptions = opts;
		},
	};

	const mockAppWithTab: any = {
		vault: { process: async () => {}, getMarkdownFiles: () => [] },
		workspace: {
			getLeaf: (arg: string) => {
				getLeafArg = arg;
				return mockLeaf;
			},
			getLeavesOfType: () => [],
			setActiveLeaf: () => {
				activeLeafFocused = true;
			},
		},
	};

	const mgr = new DailyNoteManager(mockAppWithTab);
	await mgr.openAndHighlightTask(
		{ path: 'Daily/2026-11-12.md' } as any,
		0,
		'Task line',
		true, // openInNewTab
		true // swapToNewTab
	);

	assertEqual(getLeafArg, 'tab', 'openInNewTab: requested tab leaf');
	assertEqual(openFileOptions?.active, true, 'openInNewTab: opened file as active');
	assert(activeLeafFocused, 'openInNewTab: swapped to new tab');
}

// Test 7.3: Open in new tab with swapToNewTab = false
{
	let openFileOptions: any = null;
	let activatedLeaf: any = null;

	const previousLeaf: any = {
		id: 'previous-leaf',
		parent: { selectTab: () => {} },
	};

	const newLeaf: any = {
		id: 'new-tab-leaf',
		view: Object.setPrototypeOf(
			{
				editor: {
					lineCount: () => 1,
					getLine: () => 'Task line',
					setSelection: () => {},
					scrollIntoView: () => {},
				},
				containerEl: { querySelector: () => null },
			},
			MarkdownView.prototype
		),
		openFile: async (_f: any, opts: any) => {
			openFileOptions = opts;
		},
	};

	const mockAppWithTab: any = {
		vault: { process: async () => {}, getMarkdownFiles: () => [] },
		workspace: {
			getActiveViewOfType: () => ({ leaf: previousLeaf }),
			getMostRecentLeaf: () => previousLeaf,
			getLeaf: () => newLeaf,
			getLeavesOfType: () => [],
			setActiveLeaf: (l: any) => {
				activatedLeaf = l;
			},
		},
	};

	const mgr = new DailyNoteManager(mockAppWithTab);
	await mgr.openAndHighlightTask(
		{ path: 'Daily/2026-11-12.md' } as any,
		0,
		'Task line',
		true, // openInNewTab
		false // swapToNewTab (stay in current tab)
	);

	assertEqual(openFileOptions?.active, false, 'openInNewTab background: opened file as inactive');
	assertEqual(activatedLeaf?.id, 'previous-leaf', 'openInNewTab background: kept previous tab active');
}

// ----------------------------------------------------
// 8. Code Block Parser & Prompt Tests
// ----------------------------------------------------
console.log('\n--- 8. Code Block Parser & Prompt Tests ---');

function parseCodeBlockParams(source: string) {
	let targetHeader = '';
	let explicitNote = '';
	let customLabel = '';
	let explicitDate = '';

	const lines = source.split('\n');
	for (const l of lines) {
		const hMatch = l.match(/^\s*(?:header|section)\s*:\s*(.+)$/i);
		if (hMatch && hMatch[1]) targetHeader = hMatch[1].trim();

		const nMatch = l.match(/^\s*(?:note|file|target)\s*:\s*(.+)$/i);
		if (nMatch && nMatch[1]) explicitNote = nMatch[1].trim();

		const lMatch = l.match(/^\s*(?:label|button|text)\s*:\s*(.+)$/i);
		if (lMatch && lMatch[1]) customLabel = lMatch[1].trim();

		const dMatch = l.match(/^\s*date\s*:\s*(.+)$/i);
		if (dMatch && dMatch[1]) explicitDate = dMatch[1].trim();
	}

	return { targetHeader, explicitNote, customLabel, explicitDate };
}

{
	const source = 'note: groceries\nheader: Produce\nlabel: + Buy Food\n';
	const params = parseCodeBlockParams(source);
	assertEqual(params.explicitNote, 'groceries', 'codeblock: parsed explicit note');
	assertEqual(params.targetHeader, 'Produce', 'codeblock: parsed explicit header');
	assertEqual(params.customLabel, '+ Buy Food', 'codeblock: parsed custom label');
}

{
	const source = 'note: today\nheader: Written plan\n';
	const params = parseCodeBlockParams(source);
	assertEqual(params.explicitNote, 'today', 'codeblock: parsed note today');
	assertEqual(params.targetHeader, 'Written plan', 'codeblock: parsed header Written plan');
}

{
	const source = '```task-add\n```';
	const params = parseCodeBlockParams(source);
	assertEqual(params.explicitNote, '', 'codeblock empty: note is empty string');
	assertEqual(params.targetHeader, '', 'codeblock empty: header is empty string');
}

// ----------------------------------------------------
// 9. Declarative Settings Search API Definitions Tests
// ----------------------------------------------------
console.log('\n--- 9. Declarative Settings Search API Definitions Tests ---');

{
	const mockPlugin: any = {
		settings: {
			...DEFAULT_SETTINGS,
			openNoteOnTaskAdd: true,
			openNoteInNewTab: false,
			swapToNewTab: true,
		},
		templateParser: {
			getHeaderNames: () => ['Written plan', 'Todos'],
		},
		saveSettings: async () => {},
	};

	const tab = new DailyNoteTasksSettingTab({} as any, mockPlugin);
	const defs = tab.getSettingDefinitions();

	assert(Array.isArray(defs), 'settings search: returned definitions array');

	const allItems = defs.flatMap((d: any) => (d.items ? d.items : [d]));
	assert(allItems.length > 5, 'settings search: contains multiple definitions');

	const openNoteDef = allItems.find((d: any) => d.control?.key === 'openNoteOnTaskAdd');
	assert(openNoteDef !== undefined, 'settings search: includes openNoteOnTaskAdd definition');
	assertEqual(openNoteDef?.name, 'Open note on task add', 'settings search: openNoteOnTaskAdd name matches');

	const newTabDef = allItems.find((d: any) => d.control?.key === 'openNoteInNewTab');
	assert(newTabDef !== undefined, 'settings search: includes openNoteInNewTab definition');
	assertEqual(newTabDef?.name, 'In new tab', 'settings search: in new tab name matches');
	assertEqual(newTabDef?.visible(), true, 'settings search: in new tab visible when openNoteOnTaskAdd is true');

	const swapTabDef = allItems.find((d: any) => d.control?.key === 'swapToNewTab');
	assert(swapTabDef !== undefined, 'settings search: includes swapToNewTab definition');
	assertEqual(swapTabDef?.name, 'Swap to new tab', 'settings search: swap to new tab name matches');
	assertEqual(swapTabDef?.visible(), false, 'settings search: swap to new tab hidden when openNoteInNewTab is false');

	// Toggle openNoteInNewTab to true
	mockPlugin.settings.openNoteInNewTab = true;
	assertEqual(swapTabDef?.visible(), true, 'settings search: swap to new tab visible when openNoteInNewTab is true');

	const headerLevelDef = allItems.find((d: any) => d.control?.key === 'newHeaderLevel');
	assert(headerLevelDef !== undefined, 'settings search: includes newHeaderLevel definition');
	assertEqual(headerLevelDef?.name, 'New section heading level', 'settings search: newHeaderLevel name matches');

	const addCodeBlockDef = allItems.find((d: any) => d.control?.key === 'addCodeBlockUnderNewHeaders');
	assert(addCodeBlockDef !== undefined, 'settings search: includes addCodeBlockUnderNewHeaders definition');
	assertEqual(addCodeBlockDef?.name, 'Add "+ add task" button under new sections', 'settings search: addCodeBlockUnderNewHeaders name matches');
}

// ----------------------------------------------------
// 12. Wikilinks & Auto-Pairing Tests
// ----------------------------------------------------
console.log('--- 12. Wikilinks & Auto-Pairing Tests ---');

// Test 12.1: Single wikilink preserved in cleanText and finalTaskText
{
	const r = parseTaskInput('Review [[Project Apollo]] tod 15:00', templateHeaders);
	assertEqual(r.cleanText, 'Review [[Project Apollo]]', 'wikilinks: cleanText preserves [[Project Apollo]]');
	assertEqual(r.finalTaskText, 'Review [[Project Apollo]] 15:00', 'wikilinks: finalTaskText preserves time and link');
	assertEqual(r.hasTime, true, 'wikilinks: hasTime is true');
	assertEqual(r.timeStr, '15:00', 'wikilinks: timeStr is 15:00');
}

// Test 12.2: Multiple wikilinks preserved without semantic confusion
{
	const r = parseTaskInput('Sync with [[Alice]] and [[Bob]] regarding [[Roadmap 2026]] /groceries @Produce', templateHeaders);
	assertEqual(r.targetNote, 'groceries', 'wikilinks: extracted /groceries');
	assertEqual(r.header, 'Produce', 'wikilinks: extracted @Produce');
	assertEqual(r.cleanText, 'Sync with [[Alice]] and [[Bob]] regarding [[Roadmap 2026]]', 'wikilinks: all 3 wikilinks preserved in cleanText');
}

// Test 12.3: Wikilink containing date / day words does not get swallowed by Chrono
{
	const r = parseTaskInput('Call [[Dr. Friday]] about [[May 5 Report]] tod', templateHeaders);
	assertEqual(r.date?.format('YYYY-MM-DD'), moment().format('YYYY-MM-DD'), 'wikilinks: date is today, not Friday or May 5');
	assertEqual(r.cleanText, 'Call [[Dr. Friday]] about [[May 5 Report]]', 'wikilinks: date-like note titles preserved intact');
}

// Test 12.4: Quoted target note with wikilinks
{
	const r = parseTaskInput('Follow up on [[Invoice 42]] /"Finances & Accounts" @"Q1 Taxes"', templateHeaders);
	assertEqual(r.targetNote, 'Finances & Accounts', 'wikilinks: quoted target note extracted');
	assertEqual(r.header, 'Q1 Taxes', 'wikilinks: quoted header extracted');
	assertEqual(r.cleanText, 'Follow up on [[Invoice 42]]', 'wikilinks: cleanText preserves [[Invoice 42]]');
}

// Test 12.5: Atomic Backspace simulation on empty delimiters
{
	function simulateBackspace(docText: string, cursor: number) {
		const from = cursor;
		const docLen = docText.length;

		// /""
		if (from >= 2 && from + 1 <= docLen) {
			const before = docText.slice(from - 2, from);
			const after = docText.slice(from, from + 1);
			if (before === '/"' && after === '"') {
				let deleteFrom = from - 2;
				if (deleteFrom > 0 && docText.slice(deleteFrom - 1, deleteFrom) === ' ') {
					deleteFrom -= 1;
				}
				return {
					newDoc: docText.slice(0, deleteFrom) + docText.slice(from + 1),
					newCursor: deleteFrom,
					handled: true,
				};
			}
		}

		// @""
		if (from >= 2 && from + 1 <= docLen) {
			const before = docText.slice(from - 2, from);
			const after = docText.slice(from, from + 1);
			if (before === '@"' && after === '"') {
				let deleteFrom = from - 2;
				if (deleteFrom > 0 && docText.slice(deleteFrom - 1, deleteFrom) === ' ') {
					deleteFrom -= 1;
				}
				return {
					newDoc: docText.slice(0, deleteFrom) + docText.slice(from + 1),
					newCursor: deleteFrom,
					handled: true,
				};
			}
		}

		// [[]]
		if (from >= 2 && from + 2 <= docLen) {
			const before = docText.slice(from - 2, from);
			const after = docText.slice(from, from + 2);
			if (before === '[[' && after === ']]') {
				let deleteFrom = from - 2;
				if (deleteFrom > 0 && docText.slice(deleteFrom - 1, deleteFrom) === ' ') {
					deleteFrom -= 1;
				}
				return {
					newDoc: docText.slice(0, deleteFrom) + docText.slice(from + 2),
					newCursor: deleteFrom,
					handled: true,
				};
			}
		}

		// []
		if (from >= 1 && from + 1 <= docLen) {
			const before = docText.slice(from - 1, from);
			const after = docText.slice(from, from + 1);
			if (before === '[' && after === ']') {
				let deleteFrom = from - 1;
				if (deleteFrom > 0 && docText.slice(deleteFrom - 1, deleteFrom) === ' ') {
					deleteFrom -= 1;
				}
				return {
					newDoc: docText.slice(0, deleteFrom) + docText.slice(from + 1),
					newCursor: deleteFrom,
					handled: true,
				};
			}
		}

		return { newDoc: docText, newCursor: cursor, handled: false };
	}

	// 1. Backspace inside /"" deletes the whole /"" and leading space
	const bs1 = simulateBackspace('Buy milk /""', 11);
	assertEqual(bs1.handled, true, 'backspace: /"" handled');
	assertEqual(bs1.newDoc, 'Buy milk', 'backspace: deleted /"" and leading space');
	assertEqual(bs1.newCursor, 8, 'backspace: cursor at end of Buy milk');

	// 2. Backspace inside @"" deletes the whole @"" and leading space
	const bs2 = simulateBackspace('Task @""', 7);
	assertEqual(bs2.handled, true, 'backspace: @"" handled');
	assertEqual(bs2.newDoc, 'Task', 'backspace: deleted @"" and leading space');
	assertEqual(bs2.newCursor, 4, 'backspace: cursor at end of Task');

	// 3. Backspace inside [[]] deletes the whole [[]] and leading space
	const bs3 = simulateBackspace('Check [[]]', 8);
	assertEqual(bs3.handled, true, 'backspace: [[]] handled');
	assertEqual(bs3.newDoc, 'Check', 'backspace: deleted [[]] and leading space');
	assertEqual(bs3.newCursor, 5, 'backspace: cursor at end of Check');

	// 4. Backspace inside [[]] at start of document
	const bs4 = simulateBackspace('[[]]', 2);
	assertEqual(bs4.handled, true, 'backspace: [[]] at start handled');
	assertEqual(bs4.newDoc, '', 'backspace: document is now empty');
	assertEqual(bs4.newCursor, 0, 'backspace: cursor at 0');

	// 5. Backspace with text inside [[]] is NOT intercepted (allows normal letter deletion)
	const bs5 = simulateBackspace('[[Apollo]]', 8);
	assertEqual(bs5.handled, false, 'backspace: text inside [[]] not intercepted');
}

// Test 12.6: Autocomplete delimiter boundaries (prevents false matches across quotes and spaces)
{
	const headerRegex = /@(?:"[^"\n]*|[^\s/#"'\n]*)$/;
	const noteRegex = /\/(?:"[^"\n]*|[^\s@#"'\n]*)$/;

	function matchHeader(text: string) {
		const m = text.match(headerRegex);
		if (!m) return null;
		const from = text.length - m[0].length;
		if (from > 0 && !/\s/.test(text[from - 1])) return null;
		return m[0];
	}

	function matchNote(text: string) {
		const m = text.match(noteRegex);
		if (!m) return null;
		const from = text.length - m[0].length;
		if (from > 0 && !/\s/.test(text[from - 1])) return null;
		return m[0];
	}

	// Quoted closed delimiters must NEVER match across the closing quote
	assertEqual(matchHeader('/"Spotify pomodoro app" @"Todos" asdas'), null, 'autocomplete: @"Todos" asdas does NOT match header');
	assertEqual(matchHeader('/"Spotify pomodoro app" @"Todos"'), null, 'autocomplete: closed @"Todos" does NOT match header');
	assertEqual(matchNote('/"Spotify pomodoro app" @"Todos" asdas'), null, 'autocomplete: /"Spotify..." asdas does NOT match note');
	assertEqual(matchNote('/"Spotify pomodoro app"'), null, 'autocomplete: closed /"Spotify..." does NOT match note');

	// Unquoted delimiters followed by space must NEVER match across space
	assertEqual(matchHeader('/"Spotify pomodoro app" @Todos asdas'), null, 'autocomplete: @Todos asdas does NOT match header');
	assertEqual(matchHeader('@Todos '), null, 'autocomplete: @Todos with space does NOT match header');
	assertEqual(matchNote('/groceries asdas'), null, 'autocomplete: /groceries asdas does NOT match note');
	assertEqual(matchNote('/groceries '), null, 'autocomplete: /groceries with space does NOT match note');

	// Legitimate unclosed quoted delimiters MUST match
	assertEqual(matchHeader('/"Spotify pomodoro app" @"Todos'), '@"Todos', 'autocomplete: unclosed @"Todos matches header');
	assertEqual(matchNote('/"Spotify pomodoro app'), '/"Spotify pomodoro app', 'autocomplete: unclosed /"Spotify... matches note');

	// Legitimate unquoted delimiters being actively typed MUST match
	assertEqual(matchHeader('/"Spotify pomodoro app" @Tod'), '@Tod', 'autocomplete: active @Tod matches header');
	assertEqual(matchNote('/groc'), '/groc', 'autocomplete: active /groc matches note');

	// Preceded by non-whitespace must NOT match
	assertEqual(matchHeader('user@domain.com'), null, 'autocomplete: email does not match header');
	assertEqual(matchNote('and/or'), null, 'autocomplete: and/or does not match note');
}

// Test 12.7: Parsing user task with quoted note and header followed by task text
{
	const r1 = parseTaskInput('/"Spotify pomodoro app" @"Todos" asdas', templateHeaders);
	assertEqual(r1.targetNote, 'Spotify pomodoro app', 'parser: extracted quoted target note');
	assertEqual(r1.header, 'Todos', 'parser: extracted quoted header');
	assertEqual(r1.cleanText, 'asdas', 'parser: cleanText is solely asdas');
	assertEqual(r1.finalTaskText, 'asdas', 'parser: finalTaskText is solely asdas');

	const r2 = parseTaskInput('/"Spotify pomodoro app" @Todos asdas', templateHeaders);
	assertEqual(r2.targetNote, 'Spotify pomodoro app', 'parser: extracted quoted target note with unquoted header');
	assertEqual(r2.header, 'Todos', 'parser: extracted unquoted header');
	assertEqual(r2.cleanText, 'asdas', 'parser: cleanText is solely asdas for unquoted header');
}

// Test 12.8: Header prioritization (Recent first, then topmost in note in document order)
{
	const noteHeaders = [
		{ heading: 'Overview', level: 1, fullText: '# Overview' },
		{ heading: 'Written plan', level: 2, fullText: '## Written plan' },
		{ heading: 'Todos', level: 2, fullText: '## Todos' },
		{ heading: 'Archive', level: 2, fullText: '## Archive' },
	];
	const recentHeaders = ['Todos'];

	const recentList: any[] = [];
	const remainingList: any[] = [];

	for (const recentName of recentHeaders) {
		const found = noteHeaders.find(
			(h) => h.heading.toLowerCase() === recentName.toLowerCase()
		);
		if (found && !recentList.some((r) => r.heading.toLowerCase() === found.heading.toLowerCase())) {
			recentList.push({ ...found, isRecent: true });
		}
	}

	for (const h of noteHeaders) {
		if (!recentList.some((r) => r.heading.toLowerCase() === h.heading.toLowerCase())) {
			remainingList.push(h);
		}
	}

	const sortedHeaders = [...recentList, ...remainingList];
	assertEqual(sortedHeaders[0].heading, 'Todos', 'header order: 1st is recent header (Todos)');
	assertEqual(sortedHeaders[0].isRecent, true, 'header order: 1st is marked isRecent');
	assertEqual(sortedHeaders[1].heading, 'Overview', 'header order: 2nd is topmost header in note (Overview)');
	assertEqual(sortedHeaders[2].heading, 'Written plan', 'header order: 3rd is next topmost header (Written plan)');
	assertEqual(sortedHeaders[3].heading, 'Archive', 'header order: 4th is bottom header (Archive)');

	// Verify CodeMirror boost ordering
	const boosts = sortedHeaders.map((h, index) => h.isRecent ? 90 - index : Math.max(0, 50 - index));
	assert(boosts[0] > boosts[1], 'header boost: recent header has higher boost than topmost note header');
	assert(boosts[1] > boosts[2], 'header boost: topmost note header has higher boost than 2nd header');
	assert(boosts[2] > boosts[3], 'header boost: 2nd header has higher boost than bottom header');
}

// ----------------------------------------------------
// 13. Mobile & Desktop Push Notification (ntfy) Tests
// ----------------------------------------------------
console.log('\n--- 13. Push Notification (ntfy) Tests ---');

// Test 13.1: isConfigured checks enableNotifications and ntfyTopic
{
	const mockApp = { vault: { getName: () => 'TestVault' } } as any;
	let settings = { ...DEFAULT_SETTINGS, enableNotifications: false, ntfyTopic: 'my-topic' };
	const svc = new NotificationService(mockApp, () => settings);
	assertEqual(svc.isConfigured(), false, 'notif: disabled when enableNotifications is false');

	settings = { ...DEFAULT_SETTINGS, enableNotifications: true, ntfyTopic: '   ' };
	assertEqual(svc.isConfigured(), false, 'notif: disabled when ntfyTopic is blank');

	settings = { ...DEFAULT_SETTINGS, enableNotifications: true, ntfyTopic: 'valid-topic' };
	assertEqual(svc.isConfigured(), true, 'notif: enabled when active and topic is set');
}

// Test 13.2: scheduleTaskReminder formats URL, payload, unix timestamp, and deep link
{
	const mockApp = { vault: { getName: () => 'My Vault' } } as any;
	const settings = {
		...DEFAULT_SETTINGS,
		enableNotifications: true,
		ntfyTopic: 'vault-tasks',
		notificationServerUrl: 'https://ntfy.sh',
		notificationLeadTime: 0,
		notificationPriority: 'high' as const,
		includeObsidianDeepLink: true,
	};
	const svc = new NotificationService(mockApp, () => settings);

	let capturedRequest: any = null;
	(globalThis as any).__mockRequestUrl = async (req: any) => {
		capturedRequest = req;
		return { status: 200, headers: {}, text: 'ok', json: {} };
	};

	const futureTime = moment().add(2, 'hours');
	const res = await svc.scheduleTaskReminder('Call doctor', futureTime, {
		header: 'Todos',
		noteName: 'Health',
	});

	assertEqual(res.success, true, 'notif: schedule succeeded');
	assert(Boolean(capturedRequest), 'notif: HTTP request was executed');
	assertEqual(capturedRequest.url, 'https://ntfy.sh/vault-tasks', 'notif: correct ntfy endpoint');
	assertEqual(capturedRequest.method, 'POST', 'notif: POST method used');
	assertEqual(capturedRequest.body, 'Call doctor', 'notif: task text in body');
	assertEqual(capturedRequest.headers.Priority, 'high', 'notif: high priority header');
	assertEqual(capturedRequest.headers.Title, `@Todos (${futureTime.format('HH:mm')})`, 'notif: title formatted with header and time');

	const expectedUnix = String(Math.floor(futureTime.valueOf() / 1000));
	assertEqual(capturedRequest.headers.At, expectedUnix, 'notif: exact unix timestamp in At header');
	assert(
		capturedRequest.headers.Actions.includes('obsidian://open?vault=My%20Vault&file=Health'),
		'notif: Obsidian deep link included in action'
	);
}

// Test 13.3: scheduleTaskReminder respects lead time (e.g. 10m before)
{
	const mockApp = { vault: { getName: () => 'TestVault' } } as any;
	const settings = {
		...DEFAULT_SETTINGS,
		enableNotifications: true,
		ntfyTopic: 'lead-test',
		notificationLeadTime: 10,
	};
	const svc = new NotificationService(mockApp, () => settings);

	let capturedRequest: any = null;
	(globalThis as any).__mockRequestUrl = async (req: any) => {
		capturedRequest = req;
		return { status: 200, headers: {}, text: 'ok', json: {} };
	};

	const targetTime = moment().add(1, 'hour');
	const expectedDelivery = targetTime.clone().subtract(10, 'minutes');
	const res = await svc.scheduleTaskReminder('Review budget', targetTime);

	assertEqual(res.success, true, 'notif: lead time schedule succeeded');
	const expectedUnix = String(Math.floor(expectedDelivery.valueOf() / 1000));
	assertEqual(capturedRequest.headers.At, expectedUnix, 'notif: delivery is 10 minutes prior to task time');
}

// Test 13.4: scheduleTaskReminder rejects past delivery moments
{
	const mockApp = { vault: { getName: () => 'TestVault' } } as any;
	const settings = {
		...DEFAULT_SETTINGS,
		enableNotifications: true,
		ntfyTopic: 'past-test',
		notificationLeadTime: 0,
	};
	const svc = new NotificationService(mockApp, () => settings);

	const pastTime = moment().subtract(10, 'minutes');
	const res = await svc.scheduleTaskReminder('Old task', pastTime);
	assertEqual(res.success, false, 'notif: rejected past task delivery');
	assert(res.message?.includes('past'), 'notif: error message mentions past time');
}

// Test 13.5: sendTestNotification requires topic and sends immediate test notification
{
	const mockApp = { vault: { getName: () => 'TestVault' } } as any;
	let settings = { ...DEFAULT_SETTINGS, ntfyTopic: '' };
	const svc = new NotificationService(mockApp, () => settings);

	const failRes = await svc.sendTestNotification();
	assertEqual(failRes.success, false, 'notif test: fails when topic is empty');

	settings = { ...DEFAULT_SETTINGS, ntfyTopic: 'my-test-channel' };
	let testRequest: any = null;
	(globalThis as any).__mockRequestUrl = async (req: any) => {
		testRequest = req;
		return { status: 200, headers: {}, text: 'ok', json: {} };
	};

	const okRes = await svc.sendTestNotification();
	assertEqual(okRes.success, true, 'notif test: succeeds with valid topic');
	assertEqual(testRequest.url, 'https://ntfy.sh/my-test-channel', 'notif test: sent to topic URL');
	assertEqual(testRequest.headers.At, undefined, 'notif test: immediate delivery (no At header)');
}

console.log(`\n=== ALL STRESS TESTS COMPLETED: ${passed} PASSED, ${failed} FAILED ===\n`);
if (failed > 0) {
	process.exit(1);
}

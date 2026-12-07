import { $ } from '../utils/util-dom.js';
import { getSettings, saveSettings } from '../settings.js';
import { getEffectiveSettings, getCurrentSession, setSessionOverride } from '../session.js';
import { getBindingKey } from '../utils/util-st.js';
import { updateMsgCount } from './ui-chat.js';
import {
    readNativePromptProfile, writeNativePromptSettings, writeNativePromptOrder, isPromptIncluded, promptControlKey,
} from '../features/feature-native-prompts.js';

let selectedId;
let editor;
let saving = false;
let draggedId;
let stopViewportTracking;

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function button(label, handler, icon) {
    const node = element('button', icon ? '' : label, 'scp-pm-button');
    node.type = 'button';
    if (icon) {
        const glyph = element('i', '', `fa-solid ${icon}`);
        glyph.setAttribute('aria-hidden', 'true');
        node.append(glyph);
        node.title = label;
        node.setAttribute('aria-label', label);
    }
    node.addEventListener('click', handler);
    return node;
}

function promptSwitch(input, label) {
    const control = element('label', '', 'scp-pm-switch');
    const track = element('span', '', 'scp-pm-switch-track');
    track.setAttribute('aria-hidden', 'true');
    input.setAttribute('role', 'switch');
    control.title = input.title;
    control.append(input, track);
    if (label) control.append(element('span', label));
    return control;
}

function status(message) {
    $('scp-pm-status').textContent = message;
}

function clearEditor() {
    editor = null;
    $('scp-pm-editor').replaceChildren();
}

function canDiscard() {
    return !saving && (!editor?.changed() || window.confirm('Discard unsaved changes to this preset prompt?'));
}

function focusDetail() {
    const detail = $('scp-pm-detail');
    detail.tabIndex = -1;
    detail.focus({ preventScroll: true });
    detail.scrollIntoView({ block: 'nearest' });
}

async function performWrite(control, write, onSuccess) {
    if (saving) return;
    saving = true;
    const fields = control.closest('form')?.elements;
    if (fields) for (const field of fields) field.disabled = true;
    else control.disabled = true;
    control.setAttribute('aria-busy', 'true');
    try {
        await write();
        onSuccess?.();
        refreshPromptManager();
    } catch (error) {
        if (!editor) refreshPromptManager();
        status(error.message || 'SillyTavern could not save the preset.');
        if (editor) $('scp-pm-editor').querySelector('[role="alert"]').textContent = $('scp-pm-status').textContent;
    } finally {
        control.removeAttribute('aria-busy');
        if (fields) for (const field of fields) field.disabled = false;
        else control.disabled = false;
        saving = false;
    }
}

function openEditor(profile, row) {
    const form = element('form', '', 'scp-pm-edit');
    const fields = element('div', '', 'scp-pm-edit-grid');
    const inputs = {};
    const add = (key, label, type, choices) => {
        const wrap = element('label', label, 'scp-pm-field');
        const input = element(choices ? 'select' : type === 'textarea' ? 'textarea' : 'input');
        if (choices) {
            for (const [value, text] of choices) {
                const option = element('option', text);
                option.value = value;
                input.append(option);
            }
        } else if (type !== 'textarea') input.type = type;
        if (type === 'checkbox') input.checked = row.settings[key];
        else input.value = key === 'injection_trigger' ? row.settings[key].join(', ') : row.settings[key];
        if (type === 'textarea') {
            input.rows = 10;
            wrap.classList.add('scp-pm-field-wide');
        }
        inputs[key] = input;
        wrap.append(input);
        fields.append(wrap);
    };
    add('name', 'Name', 'text');
    add('role', 'Role', '', [['system', 'System'], ['user', 'User'], ['assistant', 'Assistant']]);
    add('injection_position', 'Position', '', [['0', 'Relative'], ['1', 'In-chat at depth']]);
    add('injection_depth', 'Depth', 'number');
    add('injection_order', 'Order', 'number');
    add('injection_trigger', 'Triggers (comma-separated)', 'text');
    add('enabled', 'Enabled in SillyTavern', 'checkbox');
    add('forbid_overrides', 'Forbid overrides', 'checkbox');
    add('content', 'Prompt', 'textarea');
    const read = () => Object.fromEntries(Object.entries(inputs).map(([key, input]) => {
        let value = input.value;
        if (key === 'injection_trigger') value = value.split(',').map(trigger => trigger.trim()).filter(Boolean);
        else if (key.startsWith('injection_')) value = Number(value);
        else if (input.type === 'checkbox') value = input.checked;
        return [key, value];
    }));
    const baseline = JSON.stringify(read());
    editor = { changed: () => baseline !== JSON.stringify(read()) };
    const tokens = element('small');
    const preview = element('pre', '', 'scp-pm-text');
    const macros = element('small');
    const syntax = element('details', '', 'scp-pm-syntax');
    syntax.append(element('summary', 'Macro preview'), macros, preview);
    const updatePreview = () => {
        const text = inputs.content.value;
        const estimate = Math.ceil(text.length / 3.5);
        const delta = estimate - Math.ceil(row.content.length / 3.5);
        tokens.textContent = `~${estimate} tokens (${delta >= 0 ? '+' : ''}${delta})`;
        if (!syntax.open) return;
        const found = [...text.matchAll(/\{\{[^{}\r\n]+\}\}/g)];
        const chunks = document.createDocumentFragment();
        let cursor = 0;
        for (const match of found) {
            chunks.append(text.slice(cursor, match.index), element('mark', match[0]));
            cursor = match.index + match[0].length;
        }
        chunks.append(text.slice(cursor));
        preview.replaceChildren(chunks);
        macros.textContent = [...new Set(found.map(match => match[0]))].join(' / ') || 'No macros';
    };
    syntax.addEventListener('toggle', updatePreview);
    inputs.content.addEventListener('input', updatePreview);
    updatePreview();

    const originalKey = JSON.stringify([profile.presetName, row.id]);
    const original = getSettings().nativePromptOriginals?.[originalKey] ?? row.content;
    const diff = element('div', '', 'scp-pm-diff');
    diff.hidden = true;
    const actions = element('div', '', 'scp-pm-actions');
    const save = button('Save to preset', () => {});
    save.type = 'submit';
    actions.append(save, button('Cancel', () => {
        if (canDiscard()) { clearEditor(); refreshPromptManager(); focusDetail(); }
    }), button('Diff', () => {
        if (!diff.hidden) { diff.hidden = true; return; }
        const next = read();
        const keys = Object.keys(next).filter(key => JSON.stringify(next[key]) !== JSON.stringify(row.settings[key]));
        diff.replaceChildren(...(keys.length ? keys.flatMap(key => [
            element('strong', key.replaceAll('_', ' ')),
            element('pre', `Before: ${row.settings[key]}\n\nAfter: ${next[key]}`, 'scp-pm-text'),
        ]) : [element('p', 'No changes.') ]));
        diff.hidden = false;
        diff.scrollIntoView({ block: 'nearest' });
    }), button('Restore original', () => {
        if (!window.confirm('Replace the draft text with the original prompt?')) return;
        inputs.content.value = original;
        updatePreview();
    }));
    const editorTools = element('div', '', 'scp-pm-actions');
    const expand = button('Expand editor', () => {
        const expanded = form.classList.toggle('scp-pm-edit-expanded');
        expand.textContent = expanded ? 'Collapse editor' : 'Expand editor';
        inputs.content.scrollIntoView({ block: 'nearest' });
    });
    editorTools.append(expand, tokens);
    editorTools.classList.add('scp-pm-field-wide');
    void import('../../../../PromptManager.js').then(({ chatCompletionDefaultPrompts }) => {
        const builtIn = chatCompletionDefaultPrompts?.prompts?.find(prompt => prompt.identifier === row.id)?.content;
        if (!form.isConnected || typeof builtIn !== 'string' || !builtIn.trim()) return;
        const restore = button('Restore SillyTavern default', () => {
            if (!window.confirm('Replace the draft text with the SillyTavern default?')) return;
            inputs.content.value = builtIn;
            updatePreview();
        });
        restore.disabled = saving;
        actions.append(restore);
    }).catch(() => {});
    const error = element('p', '', 'scp-pm-error');
    error.setAttribute('role', 'alert');
    form.addEventListener('submit', event => {
        event.preventDefault();
        if (saving) return;
        if (!editor.changed()) { clearEditor(); refreshPromptManager(); focusDetail(); return; }
        error.textContent = '';
        void performWrite(save, () => writeNativePromptSettings(profile, row, read()), () => {
            const originals = getSettings().nativePromptOriginals ||= {};
            if (!Object.hasOwn(originals, originalKey)) { originals[originalKey] = row.content; saveSettings(); }
            clearEditor();
        }).then(() => { if (!editor) focusDetail(); });
    });
    inputs.content.closest('label').before(editorTools);
    form.append(element('strong', `Edit ${row.name}`),
        element('p', 'Saved edits apply to every chat using this SillyTavern preset.'), fields, actions, error, diff, syntax);
    $('scp-pm-editor').replaceChildren(form);
    refreshPromptManager();
    form.scrollIntoView({ block: 'start' });
    if (window.matchMedia('(pointer: fine)').matches) inputs.name.focus({ preventScroll: true });
    else save.focus({ preventScroll: true });
}

function movePrompt(profile, row, offset, control) {
    const visibleIds = new Set(profile.rows.filter(item => item.attached).map(item => item.id));
    const ordered = profile.order.filter(id => visibleIds.has(id));
    const index = ordered.indexOf(row.id);
    const next = index + offset;
    if (index < 0 || next < 0 || next >= ordered.length || !offset) return;
    ordered.splice(next, 0, ...ordered.splice(index, 1));
    let cursor = 0;
    const order = profile.order.map(id => visibleIds.has(id) ? ordered[cursor++] : id);
    void performWrite(control, () => writeNativePromptOrder(profile, order)).then(() => {
        const entry = [...$('scp-pm-list').children].find(node => node.dataset.promptId === row.id);
        const target = [...(entry?.querySelectorAll('button:not(:disabled)') || [])]
            .find(button => !button.hasAttribute('aria-pressed') && button.getClientRects().length);
        (target || entry?.querySelector('[aria-pressed]'))?.focus();
    });
}

function refreshPromptManager() {
    const modal = $('scp-pm-modal');
    if (!modal || modal.hidden) return;
    const profile = readNativePromptProfile();
    const settings = getEffectiveSettings();
    const session = getCurrentSession();
    const { charId, chatId } = getBindingKey();
    const canSelect = !!session && chatId !== 'default';
    const search = $('scp-pm-search').value.trim().toLowerCase();
    const filter = $('scp-pm-filter').value;
    const rows = profile.rows.filter(row => (
        (filter !== 'editable' || row.editable) && (filter !== 'enabled' || row.enabled) && (filter !== 'disabled' || !row.enabled)
        && [row.name, row.id, row.content].some(value => value.toLowerCase().includes(search))
    ));
    const selected = rows.find(row => row.id === selectedId) || rows[0];
    $('scp-pm-profile').textContent = profile.presetName || 'Active SillyTavern preset';
    $('scp-pm-scope').textContent = profile.presetName ? `SillyTavern preset · ${profile.presetName}` : '';
    const updateStatus = () => {
        const effective = getEffectiveSettings();
        const selectedCount = profile.rows.filter(row => isPromptIncluded(effective, profile, row)).length;
        let contextStatus = 'ST prompt context on';
        if (!canSelect) contextStatus = 'No active SillyTavern chat';
        else if (!effective.includeSystemPrompt) {
            const source = session.overrides?.includeSystemPrompt === false ? 'Session' : 'Global';
            contextStatus = `${source} ST System Prompt off`;
        }
        status(`${rows.length} of ${profile.rows.length} prompts · ${selectedCount} selected for Copilot · ${contextStatus}${profile.reason ? ` · ${profile.reason}` : ''}`);
    };
    updateStatus();
    const list = $('scp-pm-list');
    const scrollTop = list.scrollTop;
    const detail = $('scp-pm-detail');
    list.replaceChildren();
    detail.replaceChildren();
    detail.hidden = !selected;
    if (!selected) {
        if (!profile.reason) list.append(element('p', 'No prompts match your filters.'));
        return;
    }
    const attached = rows.filter(row => row.attached);
    for (const row of rows) {
        const item = element('div', '', 'scp-pm-nav-row');
        item.dataset.promptId = row.id;
        item.dataset.enabled = String(row.enabled);
        const include = element('input');
        include.type = 'checkbox';
        include.checked = isPromptIncluded(settings, profile, row);
        include.disabled = !canSelect || row.marker || !row.content.trim();
        include.title = !canSelect ? 'Open a SillyTavern chat to save prompt selections'
            : row.marker ? 'Dynamic SillyTavern marker' : include.disabled ? 'This prompt has no text' : 'Select for this Copilot session';
        include.setAttribute('aria-label', `Include ${row.name} in Copilot context`);
        include.addEventListener('change', () => {
            const current = readNativePromptProfile();
            const binding = getBindingKey();
            if (current.presetName !== profile.presetName || current.profileId !== profile.profileId
                || binding.charId !== charId || binding.chatId !== chatId || getCurrentSession() !== session) {
                refreshPromptManager();
                return;
            }
            const key = promptControlKey(profile, row);
            const controls = { ...session.overrides?.stPromptControls };
            if (include.checked) controls[key] = { included: true };
            else delete controls[key];
            setSessionOverride('stPromptControls', Object.keys(controls).length ? controls : undefined);
            include.checked = isPromptIncluded(getEffectiveSettings(), profile, row);
            updateStatus();
            updateMsgCount(session);
        });
        const choose = button(row.name, () => {
            if (row === selected && !editor) { focusDetail(); return; }
            if (!canDiscard()) return;
            clearEditor();
            selectedId = row.id;
            refreshPromptManager();
            focusDetail();
        });
        choose.classList.add('scp-pm-choice');
        choose.setAttribute('aria-pressed', String(row === selected));
        choose.append(element('small', `${row.enabled ? 'ST on' : 'ST off'} · ${row.role} · ~${Math.ceil(row.content.length / 3.5)} tkns`));
        item.append(promptSwitch(include), choose);
        if (!search && filter === 'all' && profile.canReorder && row.attached && !editor) {
            const index = attached.indexOf(row);
            const moves = element('div', '', 'scp-pm-moves');
            for (const [offset, direction] of [[-1, 'up'], [1, 'down']]) {
                const move = button(`Move ${row.name} ${direction}`, () => movePrompt(profile, row, offset, move), `fa-chevron-${direction}`);
                move.dataset.move = direction;
                move.disabled = !attached[index + offset];
                moves.append(move);
            }
            const grip = button(`Reorder ${row.name}`, () => {}, 'fa-grip-vertical');
            grip.classList.add('scp-pm-grip');
            grip.draggable = true;
            grip.title = 'Drag to reorder, or use the up and down arrow keys';
            grip.addEventListener('keydown', event => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                movePrompt(profile, row, event.key === 'ArrowUp' ? -1 : 1, grip);
            });
            grip.addEventListener('dragstart', event => {
                draggedId = row.id;
                event.dataTransfer.setData('text/plain', row.id);
                event.dataTransfer.effectAllowed = 'move';
            });
            grip.addEventListener('dragend', () => { draggedId = null; });
            item.addEventListener('dragover', event => { if (draggedId && draggedId !== row.id) event.preventDefault(); });
            item.addEventListener('drop', event => {
                const source = attached.findIndex(prompt => prompt.id === draggedId);
                if (source < 0) return;
                event.preventDefault();
                draggedId = null;
                movePrompt(profile, attached[source], index - source, grip);
            });
            item.append(moves, grip);
        }
        list.append(item);
    }
    list.scrollTop = scrollTop;
    const title = element('strong', selected.name);
    detail.dataset.role = selected.role;
    detail.append(title, element('small', [selected.marker ? 'Dynamic marker' : selected.role,
        selected.enabled ? 'Enabled in SillyTavern' : 'Disabled in SillyTavern',
        selected.settings && (selected.settings.injection_position === 1 ? `In-chat at depth ${selected.settings.injection_depth}` : 'Relative'),
        selected.settings && `Order ${selected.settings.injection_order}`,
        selected.settings && `Triggers: ${selected.settings.injection_trigger.join(', ') || 'all types'}`,
        selected.settings?.forbid_overrides && 'Overrides forbidden',
        selected.id,
    ].filter(Boolean).join(' · ')));
    if (selected.reason) detail.append(element('p', selected.reason));
    detail.append(element('pre', selected.content || (selected.marker ? 'SillyTavern fills this marker during generation.' : '(Empty prompt)'), 'scp-pm-text'));
    if (!editor && selected.canToggle) {
        const toggle = element('input');
        toggle.type = 'checkbox';
        toggle.checked = selected.enabled;
        toggle.title = 'Applies to every chat using this preset';
        toggle.addEventListener('change', () => {
            if (saving) { toggle.checked = selected.enabled; return; }
            void performWrite(toggle, () => writeNativePromptSettings(profile, selected, { ...selected.settings, enabled: toggle.checked }));
        });
        detail.append(promptSwitch(toggle, 'Enabled in SillyTavern · changes this preset for all chats'));
    }
    if (!editor && selected.editable) {
        const edit = button('Edit prompt', () => openEditor(profile, selected), 'fa-pen');
        edit.append(' Edit prompt');
        detail.append(edit);
    }
}

function openPromptManager() {
    const modal = $('scp-pm-modal');
    if (!modal?.hidden) return;
    selectedId = null;
    $('scp-pm-search').value = '';
    $('scp-pm-filter').value = 'all';
    const viewport = window.visualViewport;
    const place = () => {
        const height = viewport?.height ?? window.innerHeight;
        Object.assign(modal.style, {
            left: `${viewport?.offsetLeft ?? 0}px`, top: `${viewport?.offsetTop ?? 0}px`,
            width: `${viewport?.width ?? window.innerWidth}px`, height: `${height}px`,
        });
        modal.style.setProperty('--scp-pm-expanded-height', `${Math.max(100, height * 0.55)}px`);
        modal.style.setProperty('--scp-pm-viewport-height', `${height}px`);
    };
    place();
    window.addEventListener('resize', place);
    viewport?.addEventListener('resize', place);
    viewport?.addEventListener('scroll', place);
    stopViewportTracking = () => {
        window.removeEventListener('resize', place);
        viewport?.removeEventListener('resize', place);
        viewport?.removeEventListener('scroll', place);
    };
    modal.hidden = false;
    refreshPromptManager();
    modal.querySelector('.scp-pm-body').scrollTop = 0;
    (window.matchMedia('(pointer: fine)').matches ? $('scp-pm-search') : $('scp-pm-close')).focus({ preventScroll: true });
}

function closePromptManager() {
    if (!canDiscard()) return;
    clearEditor();
    $('scp-pm-modal').hidden = true;
    stopViewportTracking?.();
    stopViewportTracking = null;
    $('scp-pm-btn').focus({ preventScroll: true });
}

export function setupPromptManagerListeners() {
    const modal = $('scp-pm-modal');
    if (!modal) return;
    $('scp-pm-btn')?.addEventListener('click', openPromptManager);
    $('scp-pm-close').addEventListener('click', closePromptManager);
    $('scp-pm-search').addEventListener('input', refreshPromptManager);
    $('scp-pm-filter').addEventListener('change', refreshPromptManager);
    $('scp-pm-refresh').addEventListener('click', refreshPromptManager);
    modal.addEventListener('click', event => { if (event.target === modal) closePromptManager(); });
    modal.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.stopPropagation(); closePromptManager(); }
        if (event.key !== 'Tab') return;
        const controls = [...modal.querySelectorAll('button, input, select, textarea, summary')].filter(node => !node.disabled && node.getClientRects().length);
        const first = controls[0];
        const last = controls.at(-1);
        if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
        }
    });
    const { eventSource, event_types: events = {} } = SillyTavern.getContext();
    for (const key of ['CHAT_CHANGED', 'OAI_PRESET_CHANGED_AFTER', 'PRESET_CHANGED', 'CONNECTION_PROFILE_LOADED']) {
        if (events[key]) eventSource?.on(events[key], refreshPromptManager);
    }
}
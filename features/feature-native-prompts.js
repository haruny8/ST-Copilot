const ORDER_ID = 100001;
const busyPresets = new Set();
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const matches = (rows, id) => (rows || []).filter(row => row?.identifier === id);
const orders = source => (source.prompt_order || []).filter(group => Number(group?.character_id) === ORDER_ID);

function hostState() {
    const ctx = globalThis.SillyTavern?.getContext?.();
    const profileId = ctx?.extensionSettings?.connectionManager?.selectedProfile || '';
    const result = { profileId, presetName: '', rows: [] };
    const unavailable = reason => ({ result: { ...result, reason } });
    const select = document.getElementById('connection_profiles');
    const spinner = document.getElementById('connection_profile_spinner');
    if ((select && select.value !== profileId) || (spinner && !spinner.classList.contains('hidden'))) {
        return unavailable('SillyTavern is switching connection profiles.');
    }
    if (ctx?.mainApi && ctx.mainApi !== 'openai') {
        const system = ctx.powerUserSettings?.sysprompt;
        result.presetName = system?.name || '';
        if (typeof system?.content === 'string') result.rows.push({
            id: 'sysprompt', name: system.name || 'System prompt', role: 'system', content: system.content,
            enabled: !!system.enabled, marker: false, editable: false, attached: false,
        });
        return unavailable('Edit Text Completion system prompts in SillyTavern Advanced Formatting.');
    }
    const manager = ctx?.getPresetManager?.('openai');
    const live = ctx?.chatCompletionSettings;
    const selected = manager?.getSelectedPresetName?.();
    result.presetName = live?.preset_settings_openai || selected || '';
    result.profileId ||= 'active-preset';
    if (selected && selected !== result.presetName) return unavailable('SillyTavern is switching presets.');
    const preset = result.presetName && manager?.getCompletionPresetByName?.(result.presetName);
    if (!Array.isArray(preset?.prompts) || !Array.isArray(live?.prompts)) {
        return unavailable('The active Chat Completion preset has no available prompt definitions.');
    }
    return { ctx, result, manager, preset, live };
}

function draftReason(id, text) {
    const popup = document.getElementById('completion_prompt_manager_popup');
    const save = document.getElementById('completion_prompt_manager_popup_entry_form_save');
    const quick = document.getElementById(`${id}_prompt_quick_edit_textarea`);
    if ((popup?.classList.contains('openDrawer') && save?.dataset.pmPrompt === id) || (quick && quick.value !== text)) {
        return 'Save or discard your changes in SillyTavern first.';
    }
    return '';
}

function promptSettings(prompt, enabled) {
    return {
        name: prompt.name || prompt.identifier,
        role: prompt.role || 'system',
        content: prompt.content || '',
        injection_position: Number(prompt.injection_position ?? 0),
        injection_depth: Number(prompt.injection_depth ?? 4),
        injection_order: Number(prompt.injection_order ?? 100),
        injection_trigger: Array.isArray(prompt.injection_trigger) ? [...prompt.injection_trigger] : [],
        forbid_overrides: !!prompt.forbid_overrides,
        enabled,
    };
}

function describe(state) {
    const { result, live, preset, manager } = state;
    if (result.reason) return result;
    const liveOrders = orders(live);
    const savedOrders = orders(preset);
    const order = liveOrders[0]?.order || [];
    const identifiers = new Set([...order, ...live.prompts].map(prompt => prompt?.identifier).filter(Boolean));
    result.canReorder = liveOrders.length === 1 && savedOrders.length === 1 && equal(order, savedOrders[0].order)
        && typeof manager.savePreset === 'function';
    result.order = order.map(item => item.identifier);
    for (const id of identifiers) {
        const definitions = matches(live.prompts, id);
        const [prompt] = definitions;
        if (!prompt || id === 'scp_chat_tool_reminder' || id === 'scp_autocontinue_instruction') continue;
        const saved = matches(preset.prompts, id);
        const placements = matches(order, id);
        const enabled = placements[0]?.enabled === true;
        const settings = promptSettings(prompt, enabled);
        const marker = prompt.marker === true;
        let reason = '';
        if (definitions.length !== 1 || saved.length !== 1 || placements.length > 1 || liveOrders.length > 1 || savedOrders.length > 1) {
            reason = 'This prompt does not have a unique saved target.';
        } else if (typeof manager.savePreset !== 'function') {
            reason = 'This SillyTavern version cannot save the preset.';
        } else if (!equal(settings, promptSettings(saved[0], matches(savedOrders[0]?.order, id)[0]?.enabled === true))) {
            reason = 'Save or discard the pending changes in SillyTavern first.';
        } else {
            reason = draftReason(id, settings.content);
        }
        result.rows.push({
            id, name: settings.name, role: settings.role, content: marker ? '' : settings.content,
            systemPrompt: prompt.system_prompt === true,
            enabled, marker, attached: placements.length === 1, editable: !marker && !saved[0]?.marker && !reason && typeof prompt.content === 'string',
            canToggle: !reason, reason, settings,
        });
    }
    return result;
}

export function readNativePromptProfile() {
    try { return describe(hostState()); }
    catch { return { profileId: '', presetName: '', rows: [], reason: 'SillyTavern could not read the active preset.' }; }
}

export function promptControlKey(profile, row) {
    return JSON.stringify([profile.reason ? 'system' : 'openai', profile.presetName, row.id]);
}

export function isPromptIncluded(settings, profile, row) {
    if (row.marker || !row.content.trim()) return false;
    return settings.stPromptControls?.[promptControlKey(profile, row)]?.included === true;
}

async function saveNativePreset(state, update, isCurrent) {
    const { presetName } = state.result;
    if (busyPresets.has(presetName)) throw new Error('Another change to this preset is being saved.');
    const snapshot = JSON.stringify(state.preset);
    const next = structuredClone(state.preset);
    update(next);
    busyPresets.add(presetName);
    try {
        await state.manager.savePreset(presetName, next, { skipUpdate: true });
        const saved = state.manager.getCompletionPresetByName(presetName);
        if (JSON.stringify(saved) !== snapshot) throw new Error('The preset changed during the save. Reload it to verify the saved version.');
        const current = hostState();
        const stillActive = current.result.presetName === presetName && !!current.live;
        const canUpdateLive = stillActive && isCurrent(current);
        if (saved !== current.live || canUpdateLive || !stillActive) update(saved);
        if (canUpdateLive) {
            if (saved !== current.live) update(current.live);
            current.ctx.saveSettingsDebounced?.();
            try {
                const manager = current.ctx.promptManager || (await import('../../../../openai.js')).promptManager;
                manager?.render?.(false);
            } catch (error) {
                console.warn('[ST-Copilot] Could not redraw SillyTavern preset prompts', error);
            }
        } else if (stillActive) {
            throw new Error('The preset was saved, but SillyTavern changed while saving. Reload it to see the saved version.');
        }
    } finally {
        busyPresets.delete(presetName);
    }
}

export async function writeNativePromptSettings(profile, row, next) {
    if (!['system', 'user', 'assistant'].includes(next.role) || ![0, 1].includes(next.injection_position)
        || !Number.isInteger(next.injection_depth) || next.injection_depth < 0 || next.injection_depth > 10000
        || !Number.isInteger(next.injection_order) || Math.abs(next.injection_order) > 100000
        || !next.injection_trigger.every(trigger => ['normal', 'continue', 'impersonate', 'swipe', 'regenerate', 'quiet'].includes(trigger))) {
        throw new Error('Check the prompt role, position, depth, order, and triggers.');
    }
    const changes = Object.fromEntries(Object.entries(next).filter(([key, value]) => !equal(row.settings[key], value)));
    const { enabled, ...fields } = changes;
    const isCurrent = state => {
        const view = describe(state);
        const target = view.rows.find(item => item.id === row.id);
        return !view.reason && view.profileId === profile.profileId && view.presetName === profile.presetName
            && (Object.keys(fields).length ? target?.editable : target?.canToggle) && equal(target.settings, row.settings);
    };
    const state = hostState();
    if (!isCurrent(state)) throw new Error('The active preset or prompt changed. Review the current version before saving.');
    if (!Object.keys(changes).length) return;
    await saveNativePreset(state, source => {
        Object.assign(matches(source.prompts, row.id)[0], structuredClone(fields));
        if (typeof enabled !== 'boolean') return;
        let group = orders(source)[0];
        if (!group) (source.prompt_order ||= []).push(group = { character_id: ORDER_ID, order: [] });
        let placement = matches(group.order, row.id)[0];
        if (!placement) group.order.push(placement = { identifier: row.id });
        placement.enabled = enabled;
    }, isCurrent);
    const quick = document.getElementById(`${row.id}_prompt_quick_edit_textarea`);
    if (quick && quick.value === row.settings.content && readNativePromptProfile().presetName === profile.presetName) quick.value = next.content;
}

export async function writeNativePromptOrder(profile, identifiers) {
    const isCurrent = state => {
        const view = describe(state);
        return view.canReorder && view.profileId === profile.profileId && view.presetName === profile.presetName && equal(view.order, profile.order);
    };
    const state = hostState();
    if (!isCurrent(state)) throw new Error('The prompt order changed in SillyTavern. Refresh before reordering.');
    if (identifiers.length !== profile.order.length || new Set(identifiers).size !== identifiers.length
        || !identifiers.every(id => profile.order.includes(id))) throw new Error('Only attached preset prompts can be reordered.');
    await saveNativePreset(state, source => {
        const group = orders(source)[0];
        const byId = new Map(group.order.map(item => [item.identifier, item]));
        group.order = identifiers.map(id => byId.get(id));
    }, isCurrent);
}
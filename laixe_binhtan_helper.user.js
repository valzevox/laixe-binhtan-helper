// ==UserScript==
// @name         LAI XE Binh Tan - Anti-Cheat Bypass & Fast Timer
// @namespace    https://meet.daotaolaixebinhtan.edu.vn/
// @version      1.0.1
// @description  Bypass contextmenu/DevTools/visibility anti-cheat and accelerate lesson timers on meet.daotaolaixebinhtan.edu.vn
// @author       Astrix | @ASTRIXIOS
// @match        https://meet.daotaolaixebinhtan.edu.vn/*
// @updateURL    https://raw.githubusercontent.com/valzevox/laixe-binhtan-helper/main/laixe_binhtan_helper.obf.user.js
// @downloadURL  https://raw.githubusercontent.com/valzevox/laixe-binhtan-helper/main/laixe_binhtan_helper.obf.user.js
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    // =========================================================================
    // 1. CONFIG & STATE
    // =========================================================================
    const CFG = {
        speedMultiplier: 1,       // 1, 2, 5, 10, 20
        bypassAntiCheat: true,    // block contextmenu/visibilitychange/blur/devtools traps
        syncMediaRate: true,      // also speed up <audio>/<video> playbackRate (capped at 4x)
        logNetwork: true,         // log fetch/XHR requests to panel & console
        minTimerMs: 10            // floor for scaled setInterval/setTimeout
    };

    const BLOCKED_EVENTS = new Set([
        'contextmenu',
        'visibilitychange',
        'webkitvisibilitychange',
        'mozvisibilitychange',
        'blur',
        'focusout',
        'selectstart',
        'copy',
        'cut'
    ]);

    const DEVTOOLS_KEYS = new Set(['F12', 'I', 'J', 'C', 'U']);

    // =========================================================================
    // 2. ANTI-CHEAT BYPASS (document-start)
    // =========================================================================
    const origAddEventListener = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, listener, options) {
        if (CFG.bypassAntiCheat && typeof type === 'string') {
            const lower = type.toLowerCase();
            if (BLOCKED_EVENTS.has(lower)) {
                return; // drop anti-cheat listener
            }
            if ((lower === 'keydown' || lower === 'keyup' || lower === 'keypress') && typeof listener === 'function') {
                const wrapped = function (e) {
                    if (CFG.bypassAntiCheat && e) {
                        const key = (e.key || '').toUpperCase();
                        const isDevTools =
                            key === 'F12' ||
                            ((e.ctrlKey || e.metaKey) && e.shiftKey && DEVTOOLS_KEYS.has(key)) ||
                            ((e.ctrlKey || e.metaKey) && key === 'U');
                        if (isDevTools) return;
                    }
                    return listener.apply(this, arguments);
                };
                return origAddEventListener.call(this, type, wrapped, options);
            }
        }
        return origAddEventListener.call(this, type, listener, options);
    };

    // Neutralize inline oncontextmenu / onblur / onvisibilitychange assignments
    const blockOnProp = (obj, prop) => {
        try {
            Object.defineProperty(obj, prop, {
                configurable: true,
                get() { return null; },
                set() { /* ignored */ }
            });
        } catch (_) {}
    };

    blockOnProp(Document.prototype, 'oncontextmenu');
    blockOnProp(HTMLElement.prototype, 'oncontextmenu');
    blockOnProp(window, 'oncontextmenu');
    blockOnProp(window, 'onblur');
    blockOnProp(Document.prototype, 'onvisibilitychange');

    // Force tab visibility to always report visible
    try {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    } catch (_) {}

    // =========================================================================
    // 3. TIME-SCALE ENGINE (setInterval / setTimeout / Date.now / performance.now)
    // =========================================================================
    const origSetInterval = window.setInterval.bind(window);
    const origClearInterval = window.clearInterval.bind(window);
    const origSetTimeout = window.setTimeout.bind(window);
    const origClearTimeout = window.clearTimeout.bind(window);
    const origDateNow = Date.now.bind(Date);
    const origPerfNow = performance.now.bind(performance);
    const OrigDate = Date;

    let virtualDateBase = origDateNow();
    let realDateBase = origDateNow();
    let virtualPerfBase = origPerfNow();
    let realPerfBase = origPerfNow();

    function getVirtualDateNow() {
        const now = origDateNow();
        return virtualDateBase + (now - realDateBase) * CFG.speedMultiplier;
    }

    function getVirtualPerfNow() {
        const now = origPerfNow();
        return virtualPerfBase + (now - realPerfBase) * CFG.speedMultiplier;
    }

    function setSpeedMultiplier(newSpeed) {
        // Anchor virtual clock before changing multiplier so time never jumps backward
        virtualDateBase = getVirtualDateNow();
        realDateBase = origDateNow();
        virtualPerfBase = getVirtualPerfNow();
        realPerfBase = origPerfNow();
        CFG.speedMultiplier = newSpeed;

        if (CFG.syncMediaRate) {
            const mediaRate = Math.min(4, Math.max(1, newSpeed));
            document.querySelectorAll('audio, video').forEach((el) => {
                try { el.playbackRate = mediaRate; } catch (_) {}
            });
        }
        updateUI();
    }

    Date.now = function () {
        if (CFG.speedMultiplier === 1) return origDateNow();
        return Math.floor(getVirtualDateNow());
    };

    performance.now = function () {
        if (CFG.speedMultiplier === 1) return origPerfNow();
        return getVirtualPerfNow();
    };

    window.setInterval = function (fn, delay, ...args) {
        if (CFG.speedMultiplier === 1) return origSetInterval(fn, delay, ...args);
        const ms = Number(delay) || 0;
        const scaled = ms >= 50 ? Math.max(CFG.minTimerMs, Math.floor(ms / CFG.speedMultiplier)) : ms;
        return origSetInterval(fn, scaled, ...args);
    };

    window.setTimeout = function (fn, delay, ...args) {
        if (CFG.speedMultiplier === 1) return origSetTimeout(fn, delay, ...args);
        const ms = Number(delay) || 0;
        const scaled = ms >= 50 ? Math.max(CFG.minTimerMs, Math.floor(ms / CFG.speedMultiplier)) : ms;
        return origSetTimeout(fn, scaled, ...args);
    };

    // =========================================================================
    // 4. NETWORK LOGGER (fetch & XHR)
    // =========================================================================
    const netLogs = [];
    function pushNetLog(method, url, status) {
        if (!CFG.logNetwork) return;
        const entry = `[${new OrigDate().toLocaleTimeString()}] ${method} ${status} ${url}`;
        netLogs.unshift(entry);
        if (netLogs.length > 12) netLogs.pop();
        console.debug('[LAIXE-NET]', entry);
        updateLogUI();
    }

    const origFetch = window.fetch.bind(window);
    window.fetch = async function (input, init) {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        const method = (init && init.method) || 'GET';
        try {
            const res = await origFetch(input, init);
            pushNetLog(method.toUpperCase(), url, res.status);
            return res;
        } catch (err) {
            pushNetLog(method.toUpperCase(), url, 'ERR');
            throw err;
        }
    };

    const origXHROpen = XMLHttpRequest.prototype.open;
    const origXHRSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
        this._lxMethod = (method || 'GET').toUpperCase();
        this._lxUrl = url || '';
        return origXHROpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
        this.addEventListener('loadend', () => {
            pushNetLog(this._lxMethod || 'XHR', this._lxUrl || '', this.status);
        });
        return origXHRSend.apply(this, arguments);
    };

    // =========================================================================
    // 5. FLOATING CONTROL UI
    // =========================================================================
    let panelEl = null;
    let logEl = null;
    let statusEl = null;

    function updateUI() {
        if (!panelEl) return;
        panelEl.querySelectorAll('[data-speed]').forEach((btn) => {
            const s = Number(btn.getAttribute('data-speed'));
            btn.style.background = s === CFG.speedMultiplier ? '#10b981' : '#27272a';
            btn.style.color = s === CFG.speedMultiplier ? '#09090b' : '#e4e4e7';
        });
    }

    function updateLogUI() {
        if (!logEl) return;
        logEl.textContent = netLogs.join('\n') || 'Chưa có request nào...';
    }

    function mountUI() {
        if (document.getElementById('lx-helper-panel')) return;
        panelEl = document.createElement('div');
        panelEl.id = 'lx-helper-panel';
        panelEl.style.cssText = [
            'position:fixed', 'bottom:16px', 'right:16px', 'z-index:999999',
            'width:290px', 'background:#18181b', 'color:#f4f4f5',
            'border:1px solid #3f3f46', 'border-radius:10px',
            'font-family:system-ui,-apple-system,sans-serif', 'font-size:12px',
            'box-shadow:0 10px 25px rgba(0,0,0,0.45)', 'padding:10px'
        ].join(';');

        panelEl.innerHTML = `
            <div id="lx-drag" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;cursor:move;user-select:none;">
                <strong style="color:#10b981;font-size:13px;">⚡ LAI XE Helper</strong>
                <div style="display:flex;gap:4px;align-items:center;">
                    <button id="lx-bypass-btn" style="background:#10b981;color:#09090b;border:none;border-radius:4px;padding:2px 6px;cursor:pointer;font-weight:600;font-size:10px;">Bypass: ON</button>
                    <button id="lx-min-btn" style="background:#27272a;color:#e4e4e7;border:none;border-radius:4px;padding:2px 7px;cursor:pointer;">_</button>
                </div>
            </div>
            <div id="lx-body">
                <div style="margin-bottom:6px;color:#a1a1aa;">Tốc độ Timer:</div>
                <div style="display:flex;gap:4px;margin-bottom:8px;">
                    ${[1, 2, 5, 10, 20].map(s => `<button data-speed="${s}" style="flex:1;padding:5px 0;border:none;border-radius:4px;cursor:pointer;font-weight:600;">${s}x</button>`).join('')}
                </div>
                <div id="lx-status" style="margin-bottom:8px;padding:6px;background:#27272a;border-radius:4px;font-family:monospace;font-size:11px;">
                    Timer: -- | Tiến độ: --
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                    <span style="color:#a1a1aa;">Network Log:</span>
                    <button id="lx-copy-log" style="background:#27272a;color:#e4e4e7;border:none;border-radius:4px;padding:2px 6px;cursor:pointer;font-size:10px;">Copy Logs</button>
                </div>
                <pre id="lx-netlog" style="margin:0;max-height:80px;overflow:auto;background:#09090b;padding:5px;border-radius:4px;font-size:10px;white-space:pre-wrap;word-break:break-all;color:#a1a1aa;">Chưa có request nào...</pre>
            </div>
        `;

        document.body.appendChild(panelEl);
        logEl = panelEl.querySelector('#lx-netlog');
        statusEl = panelEl.querySelector('#lx-status');

        // Draggable header
        const dragEl = panelEl.querySelector('#lx-drag');
        let dragging = false, offX = 0, offY = 0;
        dragEl.addEventListener('mousedown', (e) => {
            if (e.target.tagName === 'BUTTON') return;
            dragging = true;
            const rect = panelEl.getBoundingClientRect();
            offX = e.clientX - rect.left;
            offY = e.clientY - rect.top;
            panelEl.style.right = 'auto';
            panelEl.style.bottom = 'auto';
            panelEl.style.left = rect.left + 'px';
            panelEl.style.top = rect.top + 'px';
        });
        origAddEventListener.call(document, 'mousemove', (e) => {
            if (!dragging) return;
            panelEl.style.left = Math.max(0, e.clientX - offX) + 'px';
            panelEl.style.top = Math.max(0, e.clientY - offY) + 'px';
        });
        origAddEventListener.call(document, 'mouseup', () => { dragging = false; });

        // Copy logs button
        const copyBtn = panelEl.querySelector('#lx-copy-log');
        copyBtn.addEventListener('click', () => {
            const text = netLogs.join('\n') || 'Chưa có request nào...';
            navigator.clipboard.writeText(text).then(() => {
                copyBtn.textContent = 'Copied!';
                origSetTimeout(() => { copyBtn.textContent = 'Copy Logs'; }, 1500);
            }).catch(() => {
                copyBtn.textContent = 'Lỗi copy';
                origSetTimeout(() => { copyBtn.textContent = 'Copy Logs'; }, 1500);
            });
        });

        // Bypass toggle
        const bypassBtn = panelEl.querySelector('#lx-bypass-btn');
        bypassBtn.addEventListener('click', () => {
            CFG.bypassAntiCheat = !CFG.bypassAntiCheat;
            bypassBtn.textContent = CFG.bypassAntiCheat ? 'Bypass: ON' : 'Bypass: OFF';
            bypassBtn.style.background = CFG.bypassAntiCheat ? '#10b981' : '#ef4444';
            bypassBtn.style.color = CFG.bypassAntiCheat ? '#09090b' : '#ffffff';
        });

        panelEl.querySelectorAll('[data-speed]').forEach((btn) => {
            btn.addEventListener('click', () => {
                setSpeedMultiplier(Number(btn.getAttribute('data-speed')));
            });
        });

        const bodyEl = panelEl.querySelector('#lx-body');
        panelEl.querySelector('#lx-min-btn').addEventListener('click', () => {
            bodyEl.style.display = bodyEl.style.display === 'none' ? 'block' : 'none';
        });

        updateUI();
        updateLogUI();

        origSetInterval(() => {
            if (!statusEl) return;
            const cd = document.querySelector('#countdown');
            const pr = document.querySelector('#progressText');
            statusEl.textContent = `Timer: ${cd ? cd.textContent.trim() : '--'} | Tiến độ: ${pr ? pr.textContent.trim() : '--'}`;
        }, 500);
    }

    if (document.readyState === 'loading') {
        origAddEventListener.call(document, 'DOMContentLoaded', mountUI);
    } else {
        mountUI();
    }
})();

// Preferencia visual local; no modifica ni publica turnos.
window.formatExcelDate = (iso) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!match) return '';
    const months = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
    return match[3] + '/' + months[Number(match[2]) - 1] + '/' + match[1].slice(-2);
};
(() => {
    const initSidebar = () => {
        const toggle = document.getElementById('sidebarToggle');
        if (!toggle) return;
        document.querySelectorAll('.sidebar .menu-item, .sidebar .btn-publish-premium').forEach(button => {
            const label = button.querySelector('span')?.textContent.trim();
            if (label) { button.title = label; button.setAttribute('aria-label', label); }
        });
        const apply = collapsed => {
            document.body.classList.toggle('sidebar-collapsed', collapsed);
            toggle.setAttribute('aria-expanded', String(!collapsed));
            toggle.title = collapsed ? 'Ampliar menú' : 'Minimizar menú';
            toggle.setAttribute('aria-label', toggle.title);
            toggle.textContent = collapsed ? '»' : '«';
        };
        let collapsed = false;
        try { collapsed = localStorage.getItem('turnos.sidebarCollapsed') === '1'; } catch (_) {}
        apply(collapsed);
        toggle.addEventListener('click', () => {
            const next = !document.body.classList.contains('sidebar-collapsed');
            apply(next);
            try { localStorage.setItem('turnos.sidebarCollapsed', next ? '1' : '0'); } catch (_) {}
        });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSidebar);
    else initSidebar();
})();


// NAVEGACIÓN SEMANAL EN PERIODO DE MODO EXCEL (◀ / ▶)
window.changeExcelWeek = (deltaWeeks) => {
    const curStart = document.getElementById('excelDateStart')?.value;
    if (!curStart) return;

    const baseD = new Date(curStart + 'T12:00:00');
    baseD.setDate(baseD.getDate() + (deltaWeeks * 7));
    
    const monday = window.getMonday(baseD);
    const sunday = new Date(monday);
    sunday.setDate(sunday.getDate() + 6);

    const newStart = window.isoDate(monday);
    const newEnd = window.isoDate(sunday);

    if (document.getElementById('excelDateStart')) document.getElementById('excelDateStart').value = newStart;
    if (document.getElementById('excelDateEnd')) document.getElementById('excelDateEnd').value = newEnd;
    
    window._excelPreset = {
        dateStart: newStart,
        dateEnd: newEnd,
        hotel: document.getElementById('excelHotel')?.value || 'all'
    };

    window.renderExcelView();
};


// REORDENACIÓN MANUAL DE FILAS EN VISTA PREVIA
window.findManualOrderIndex = (manualList, emp) => {
    if (!Array.isArray(manualList) || !manualList.length || !emp) return -1;
    const rawId = String(emp.employee_id || emp.empleado_id || emp.id || '').trim();
    const rawNom = String(emp.nombre || emp.nombreVisible || emp.displayName || '').trim();
    const normId = window.normalizeId ? window.normalizeId(rawId) : rawId.toLowerCase();
    const normNom = window.normalizeId ? window.normalizeId(rawNom) : rawNom.toLowerCase();

    for (let i = 0; i < manualList.length; i++) {
        const item = String(manualList[i] || '').trim();
        const normItem = window.normalizeId ? window.normalizeId(item) : item.toLowerCase();
        if (normItem && (normItem === normId || normItem === normNom)) return i;
        if (item && (item === rawId || item === rawNom)) return i;

        // Aliases específicos conocidos
        if ((normItem === 'elena' || normItem === 'emp-0018') && (normId === 'elena' || normId === 'emp-0018' || normNom === 'elena')) return i;
        if ((normItem === 'sandra' || normItem === 'emp-0017') && (normId === 'sandra' || normId === 'emp-0017' || normNom.includes('sánchez') || normNom.includes('sanchez'))) return i;
        if ((normItem.includes('sanchez') || normItem.includes('sánchez')) && (normNom.includes('sanchez') || normNom.includes('sánchez'))) return i;
    }
    return -1;
};

window.movePreviewRow = (hotel, weekStart, currentIndex, delta) => {
    const normHotel = window.normalizeId ? window.normalizeId(hotel) : String(hotel || '').trim().toLowerCase();
    const manualOrderKey = 'admin_custom_order_' + hotel + '_' + weekStart;
    
    // 1. Obtener empleados del último render (snapshot o backup en memoria)
    let hData = window._lastRenderedPreviewSnapshotSource?.hoteles?.find(h => 
        (window.normalizeId ? window.normalizeId(h.hotel) : String(h.hotel || '').trim().toLowerCase()) === normHotel
    );
    let rows = hData?.empleados;
    if (!rows || rows.length === 0) {
        rows = window._lastRenderedEmployees?.[hotel + '_' + weekStart] ||
               window._lastRenderedEmployees?.[normHotel + '_' + weekStart];
    }
    // Fallback: extraer directamente del DOM de la tabla
    if (!rows || rows.length === 0) {
        const tables = Array.from(document.querySelectorAll('table[data-hotel]'));
        const targetTable = tables.find(t => (window.normalizeId ? window.normalizeId(t.dataset.hotel) : String(t.dataset.hotel || '').toLowerCase().trim()) === normHotel);
        if (targetTable) {
            const trs = targetTable.querySelectorAll('tbody tr[data-emp-id]');
            if (trs.length) {
                rows = Array.from(trs).map(tr => ({
                    empleado_id: tr.dataset.empId,
                    nombre: tr.dataset.empName || tr.dataset.empId,
                    nombreVisible: tr.dataset.empName || tr.dataset.empId,
                    rowType: tr.dataset.isAbs === '1' ? 'ausencia_informativa' : 'operativo',
                    isAbsentInformative: tr.dataset.isAbs === '1'
                }));
            }
        }
    }
    if (!rows || rows.length === 0) {
        console.warn('[movePreviewRow] No hay filas disponibles para reordenar en', hotel, weekStart);
        return;
    }

    const newIndex = currentIndex + delta;
    if (newIndex < 0 || newIndex >= rows.length) return;

    const cur = rows[currentIndex];
    const nxt = rows[newIndex];
    const isAbsCur = cur?.rowType === 'ausencia_informativa' || cur?.isAbsentInformative;
    const isAbsNxt = nxt?.rowType === 'ausencia_informativa' || nxt?.isAbsentInformative;

    // No mover ausencias informativas ni intercambiar un puesto operativo con una ausencia informativa
    if (isAbsCur || isAbsNxt) {
        return;
    }

    const currentIds = rows.map(r => r.nombreVisible || r.nombre || r.empleado_id);
    const [moved] = currentIds.splice(currentIndex, 1);
    currentIds.splice(newIndex, 0, moved);

    localStorage.setItem(manualOrderKey, JSON.stringify(currentIds));
    if (window.invalidatePreviewSnapshotCache) window.invalidatePreviewSnapshotCache('manual_move');
    window.renderPreview();
};

window.resetPreviewRowOrder = (hotel, weekStart) => {
    const manualOrderKey = 'admin_custom_order_' + hotel + '_' + weekStart;
    localStorage.removeItem(manualOrderKey);
    if (window.invalidatePreviewSnapshotCache) window.invalidatePreviewSnapshotCache('reset_order');
    window.renderPreview();
};

// describeCell centralizado en turnos-rules.js

window.formatDisplayName = (name) => {
    if (!name) return '';
    return name.replace(/_DUP_.*$/, '').replace(/_CT$/, '').replace(/_/g, ' ').trim();
};
window.$ = (s) => document.querySelector(s);
window.$$ = (s) => document.querySelectorAll(s);
window.safeGet = (id) => document.getElementById(id) || { textContent: '', style: {}, innerHTML: '', value: '' };
window.isoDate = (date) => {
    if (!date) return null;
    const d = (typeof date === 'string') ? new Date(date) : date;
    if (isNaN(d.getTime())) return null;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};
window._previewCacheRevision = 1;
window._lastRenderedPreviewSnapshotSource = null;

window.invalidatePreviewSnapshotCache = (reason) => {
    window._previewCacheRevision++;
    if (window.DEBUG_MODE) {
        console.log(`[CACHE_INVALIDATION] Cache invalidated. Reason: ${reason}. New revision: ${window._previewCacheRevision}`);
    }
    window._lastRenderedPreviewSnapshotSource = null;
    window._employeeProfileDataCache = null;
    window._employeeProfileBaseIndexCache = null;
    window._employeeProfileModelCache = null;
};

window.fmtDateLegacy = (dateStr) => {
    if (!dateStr) return '—';
    const parts = String(dateStr).split('-');
    if (parts.length !== 3) return dateStr;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

// Overrides for substitute identification, hotel wildcards and coverage resolutions
window.getEmployeeKeys = (empId) => {
    const norm = window.normalizeId ? window.normalizeId(empId) : String(empId || '').trim().toLowerCase();
    const keys = new Set([norm]);
    const emp = (window.empleadosGlobales || []).find(e => 
        (window.normalizeId ? window.normalizeId(e.id) : String(e.id || '').trim().toLowerCase()) === norm || 
        (window.normalizeId ? window.normalizeId(e.nombre) : String(e.nombre || '').trim().toLowerCase()) === norm ||
        (window.normalizeId ? window.normalizeId(e.id_interno) : String(e.id_interno || '').trim().toLowerCase()) === norm
    );
    if (emp) {
        if (emp.id) keys.add(window.normalizeId ? window.normalizeId(emp.id) : String(emp.id || '').trim().toLowerCase());
        if (emp.nombre) keys.add(window.normalizeId ? window.normalizeId(emp.nombre) : String(emp.nombre || '').trim().toLowerCase());
        if (emp.id_interno) keys.add(window.normalizeId ? window.normalizeId(emp.id_interno) : String(emp.id_interno || '').trim().toLowerCase());
    }
    return Array.from(keys);
};

const origEventoPerteneceAHotel = window.eventoPerteneceAHotel;
window.eventoPerteneceAHotel = (evento, hotel) => {
    const rowHotel = window.normalizeId ? window.normalizeId(hotel) : String(hotel || '').trim().toLowerCase();
    if (rowHotel === 'ambos hoteles' || rowHotel === 'ambos') return true;
    if (origEventoPerteneceAHotel) {
        return origEventoPerteneceAHotel(evento, hotel);
    }
    const eventHotel = window.normalizeId ? window.normalizeId(window.getEventoHotel ? window.getEventoHotel(evento) : (evento.hotel || evento.hotel_id)) : String(evento.hotel || evento.hotel_id || '').trim().toLowerCase();
    if (!eventHotel) return true;
    return eventHotel === rowHotel;
};

if (!window.eventoPerteneceAEmpleado) {
    window.eventoPerteneceAEmpleado = (evento, empleadoId, context = {}) => {
        return window.ShiftResolver?.eventoPerteneceAEmpleado
            ? window.ShiftResolver.eventoPerteneceAEmpleado(evento, empleadoId, context)
            : false;
    };
}

if (!window.isTitularOfAbsence) {
    window.isTitularOfAbsence = (evento, empleadoId, context = {}) => {
        return window.ShiftResolver?.isTitularOfAbsence
            ? window.ShiftResolver.isTitularOfAbsence(evento, empleadoId, context)
            : false;
    };
}

const origResolveEmployeeDay = window.resolveEmployeeDay;
window.resolveEmployeeDay = (options) => {
    if (!origResolveEmployeeDay) return null;
    const res = origResolveEmployeeDay(options);
    // Si el empleado está cesado en esta fecha, respetar el '—' sin sobreescribir
    if (res && res.esBajaEmpresa) return res;
    if (res && (!res.turno || res.turno === '—')) {
        const empId = window.normalizeId ? window.normalizeId(options.empleadoId) : String(options.empleadoId || '').trim().toLowerCase();
        const date = window.normalizeDate ? window.normalizeDate(options.fecha) : String(options.fecha || '').slice(0, 10);
        const eventos = options.eventos || [];
        const baseIndex = options.baseIndex || {};
        const uCtx = window.ShiftResolver?.createIdentityContext 
            ? window.ShiftResolver.createIdentityContext({ baseIndex }) 
            : { baseIndex };
        uCtx.hotel = options.hotel;

        const activeEvents = eventos.filter(ev => {
            if ((window.normalizeEstado ? window.normalizeEstado(ev.estado) : String(ev.estado || '').toLowerCase()) === 'anulado') return false;
            if (window.eventoAplicaEnFecha && !window.eventoAplicaEnFecha(ev, date)) return false;
            if (window.eventoPerteneceAEmpleado(ev, empId, uCtx)) return true;
            return false;
        });
        
        const covEvent = activeEvents.find(ev => {
            const tipo = window.normalizeTipo ? window.normalizeTipo(ev.tipo) : String(ev.tipo || '').toUpperCase();
            if (['VAC', 'BAJA', 'PERMISO', 'PERM', 'SUSTITUCION', 'COBERTURA'].includes(tipo)) {
                return !window.isTitularOfAbsence(ev, empId, uCtx);
            }
            return false;
        });
        
        if (covEvent) {
            const explicitTurn = covEvent.turno || covEvent.shift || covEvent.label || covEvent.codigo || 
                                 covEvent.tipoTurno || covEvent.nombre_turno || covEvent.horario ||
                                 covEvent.payload?.turno || covEvent.payload?.shift || covEvent.payload?.label || 
                                 covEvent.payload?.codigo || covEvent.payload?.tipoTurno || covEvent.payload?.horario;
            if (explicitTurn) {
                res.turno = explicitTurn;
                res.turnoFinal = explicitTurn;
                res.estadoFinal = 'NORMAL';
            }
        }
    }
    return res;
};

window._previewMode = 'weekly';
window._previewDate = window.isoDate(new Date()); 

window.getWeekStartISO = (date) => {
    const d = new Date(date + 'T12:00:00');
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    return window.isoDate(new Date(d.setDate(diff)));
};

window.getDayOffsetFromWeek = (weekStart, date) => {
    const s = new Date(weekStart + 'T12:00:00');
    const d = new Date(date + 'T12:00:00');
    return Math.round((d - s) / 86400000);
};

window.addIsoDays = (iso, days) => {
    const d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + days);
    return window.isoDate(d);
};

window.getFechasSemana = (weekStart) => {
    return [0,1,2,3,4,5,6].map(i => window.addIsoDays(weekStart, i));
};

window.getMonday = (date) => {
    const d = new Date(date);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(d.setDate(diff));
};

window.escapeHtml = (text) => {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = window.fixMojibake ? window.fixMojibake(text) : text;
    return div.innerHTML;
};

window.fixMojibake = (value) => {
    if (value === null || value === undefined) return value;
    let s = String(value);
    for (let i = 0; i < 3 && /[ÃƒÃ‚Ã¢]/.test(s); i++) {
        try {
            const decoded = decodeURIComponent(escape(s));
            if (!decoded || decoded === s || decoded.includes('\uFFFD')) break;
            s = decoded;
        } catch (_) {
            break;
        }
    }
    const replacements = [
        ['Ma\u00c3\u00b1ana', 'Ma\u00f1ana'], ['MA\u00c3\u2018ANA', 'MA\u00d1ANA'],
        ['Gesti\u00c3\u00b3n', 'Gesti\u00f3n'], ['Operaci\u00c3\u00b3n', 'Operaci\u00f3n'],
        ['Sincronizaci\u00c3\u00b3n', 'Sincronizaci\u00f3n'], ['Revisi\u00c3\u00b3n', 'Revisi\u00f3n'],
        ['P\u00c3\u00bablica', 'P\u00fablica'], ['Pr\u00c3\u00b3xima', 'Pr\u00f3xima'], ['Pr\u00c3\u00b3ximo', 'Pr\u00f3ximo'],
        ['pr\u00c3\u00b3ximos', 'pr\u00f3ximos'], ['Configuraci\u00c3\u00b3n', 'Configuraci\u00f3n'],
        ['Publicaci\u00c3\u00b3n', 'Publicaci\u00f3n'], ['Edici\u00c3\u00b3n', 'Edici\u00f3n'],
        ['Resoluci\u00c3\u00b3n', 'Resoluci\u00f3n'], ['Planificaci\u00c3\u00b3n', 'Planificaci\u00f3n'],
        ['programaci\u00c3\u00b3n', 'programaci\u00f3n'], ['c\u00c3\u00b3digo', 'c\u00f3digo'],
        ['C\u00c3\u00b3digo', 'C\u00f3digo'], ['d\u00c3\u00adas', 'd\u00edas'], ['D\u00c3\u00adas', 'D\u00edas'],
        ['a\u00c3\u00b1o', 'a\u00f1o'], ['A\u00c3\u00b1adir', 'A\u00f1adir'], ['A\u00c3\u00b1o', 'A\u00f1o'],
        ['m\u00c3\u00a1ximo', 'm\u00e1ximo'], ['v\u00c3\u00a1lido', 'v\u00e1lido'], ['vac\u00c3\u00ado', 'vac\u00edo'],
        ['ubicaci\u00c3\u00b3n', 'ubicaci\u00f3n'], ['secci\u00c3\u00b3n', 'secci\u00f3n'],
        ['t\u00c3\u00a9cnico', 't\u00e9cnico'], ['hist\u00c3\u00b3rico', 'hist\u00f3rico'],
        ['err\u00c3\u00b3neamente', 'err\u00f3neamente'], ['S\u00c3\u00ad', 'S\u00ed'], ['Est\u00c3\u00a1s', 'Est\u00e1s'],
        ['\u00c2\u00bf', '\u00bf'], ['\u00c2\u00a1', '\u00a1'], ['\u00c2\u00b7', '\u00b7'], ['\u00c2\u00ba', '\u00ba'], ['\u00c2\u00aa', '\u00aa'],
        ['\u00e2\u20ac\u201d', '\u2014'], ['\u00e2\u20ac\u201c', '\u2013'], ['\u00e2\u20ac\u00a2', '\u2022'],
        ['\u00e2\u2020\u2019', '\u2192'], ['\u00e2\u2020\u201d', '\u2194'],
        ['\u00e2\u0153\u201c', '\u2713'], ['\u00e2\u0153\u2026', '\u2705'],
        ['\u00f0\u0178\u201d\u201e', '\u{1F504}'], ['\u00f0\u0178\u201c\u0152', '\u{1F4CC}'],
        ['\u00f0\u0178\u00a4\u2019', '\u{1F912}'], ['\u00f0\u0178\u0152\u2122', '\u{1F319}'], ['\u00f0\u0178\u0161\u20ac', '\u{1F680}']
    ];
    for (let pass = 0; pass < 2; pass += 1) {
        for (const [bad, good] of replacements) s = s.split(bad).join(good);
    }
    return s;
};

window.sanitizeMojibakeInDOM = (root = document.body) => {
    if (!root || !window.fixMojibake) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(node => {
        const fixed = window.fixMojibake(node.nodeValue);
        if (fixed !== node.nodeValue) node.nodeValue = fixed;
    });
    root.querySelectorAll?.('[title], [placeholder], [value]').forEach(el => {
        ['title', 'placeholder'].forEach(attr => {
            if (el.hasAttribute(attr)) {
                const fixed = window.fixMojibake(el.getAttribute(attr));
                if (fixed !== el.getAttribute(attr)) el.setAttribute(attr, fixed);
            }
        });
    });
};

window.installMojibakeSanitizer = () => {
    if (window._mojibakeObserverInstalled || !document.body) return;
    window._mojibakeObserverInstalled = true;
    window.sanitizeMojibakeInDOM();
    const observer = new MutationObserver(mutations => {
        for (const m of mutations) {
            if (m.type === 'childList') m.addedNodes.forEach(n => {
                if (n.nodeType === Node.TEXT_NODE) {
                    const fixed = window.fixMojibake(n.nodeValue);
                    if (fixed !== n.nodeValue) n.nodeValue = fixed;
                } else if (n.nodeType === Node.ELEMENT_NODE) {
                    window.sanitizeMojibakeInDOM(n);
                }
            });
            if (m.type === 'characterData') {
                const fixed = window.fixMojibake(m.target.nodeValue);
                if (fixed !== m.target.nodeValue) m.target.nodeValue = fixed;
            }
        }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', window.installMojibakeSanitizer, { once: true });
} else {
    window.installMojibakeSanitizer();
}

if (!window._nativeAlert) window._nativeAlert = window.alert.bind(window);
window.alert = (message) => window._nativeAlert(window.fixMojibake ? window.fixMojibake(message) : message);
if (!window._nativeConfirm) window._nativeConfirm = window.confirm.bind(window);
window.confirm = (message) => window._nativeConfirm(window.fixMojibake ? window.fixMojibake(message) : message);

window.addLog = (msg, type = 'info') => {
    console.log(`[${type.toUpperCase()}] ${msg}`);
    const timeline = document.getElementById('dashboard-timeline');
    if (timeline) {
        const item = document.createElement('div');
        item.className = `activity-log-item ${type}`;
        item.style = 'padding: 10px 20px; border-bottom: 1px solid #eee; font-size: 0.8rem;';
        item.innerHTML = `<strong>${new Date().toLocaleTimeString()}</strong> ${msg}`;
        timeline.prepend(item);
    }
};

window.getAvailableHotels = async () => {
    try {
        const hotels = await window.TurnosDB.getHotels();
        if (hotels && hotels.length > 0) return hotels;
    } catch(e) {}
    return ['Cumbria Spa&Hotel', 'Sercotel Guadiana'];
};

// --- V9 EXCEL ORDER MAP HELPERS ---
window.v9ExcelOrderMap = null;

window.resolveId = window.resolveId || ((raw) => window.normalizeId ? window.normalizeId(raw) : String(raw || '').trim());

/**
 * Resuelve un ID de empleado (ej: 'EMP-0018') o nombre raw al nombre visible.
 * Busca en window.empleadosGlobales. Usado por cambios-module.js y otros módulos.
 */
window.getEmployeeDisplayName = (idOrName) => {
    if (!idOrName) return '—';
    const emps = window.empleadosGlobales || [];
    const norm = window.normalizeId ? window.normalizeId(idOrName) : String(idOrName).trim().toLowerCase();
    const found = emps.find(e =>
        (window.normalizeId ? window.normalizeId(e.id) : String(e.id || '').toLowerCase()) === norm ||
        (window.normalizeId ? window.normalizeId(e.nombre) : String(e.nombre || '').toLowerCase()) === norm ||
        (window.normalizeId ? window.normalizeId(e.id_interno) : String(e.id_interno || '').toLowerCase()) === norm
    );
    return found?.display_name || found?.nombre || found?.name || idOrName;
};


window.getAdminPanelVersion = function () {
    try {
        const script = document.querySelector('script[src*="admin.js"]');
        if (!script) return 'v?';
        const src = script.getAttribute('src') || '';
        const match = src.match(/[?&]v=([^&]+)/);
        if (match && match[1]) {
            return `v${match[1]}`;
        }
        return 'v?';
    } catch (err) {
        return 'v?';
    }
};

window.normalizeV9Key = (value) => {
    if (value === null || value === undefined) return '';
    let s = String(value);
    
    // 1. Convertir a string segura (ya hecho arriba)
    
    // 2. Normalizar Unicode NFKD (separa diacríticos)
    s = s.normalize('NFKD');
    
    // 3. Eliminar marcas diacríticas (acentos, virgulillas, etc.)
    s = s.replace(/[\u0300-\u036f]/g, '');
    
    // 4. Eliminar soft hyphen (\u00AD)
    s = s.replace(/\u00AD/g, '');
    
    // 5. Eliminar zero-width chars
    s = s.replace(/[\u200B-\u200D\uFEFF]/g, '');
    
    // 6. Eliminar caracteres de control
    s = s.replace(/[\u0000-\u001F\u007F-\u009F]/g, '');
    
    // 7. Sustituir apóstrofes y guiones raros
    s = s.replace(/['`Â´â‚¬Ëœ']/g, "'").replace(/[â‚¬Ââ‚¬'â‚¬'–—Û¥]/g, "-");
    
    // 8. Sustituir espacios no separables por espacio normal
    s = s.replace(/[\u00A0\u202F]/g, " ");
    
    // 9. Colapsar espacios múltiples
    s = s.replace(/\s+/g, ' ');
    
    // 10. Trim
    s = s.trim();
    
    // 11. Lowercase
    s = s.toLowerCase();
    
    return s;
};

// Alias para retrocompatibilidad si fuera necesario, pero usaremos el nuevo nombre
window.normalizeForV9 = window.normalizeV9Key;

window.loadV9ExcelOrderMap = async () => {
    if (window.v9ExcelOrderMap) return window.v9ExcelOrderMap;
    
    let rawData = null;
    
    // 1. Intentar usar variable global pre-cargada (Bypass CORS en file://)
    if (window._v9_excel_order_data) {
        console.log("[V9_ORDER] Usando mapa de orden pre-cargado desde JS variable.");
        rawData = window._v9_excel_order_data;
    } else {
        try {
            console.log("[V9_ORDER] Cargando mapa de orden desde data/v9_excel_order_map.json...");
            const response = await fetch('data/v9_excel_order_map.json');
            if (response.ok) {
                rawData = await response.json();
            }
        } catch (err) {
            console.warn("[V9_ORDER] Error al cargar JSON (CORS?).");
        }
    }

    if (!rawData) {
        console.warn("[V9_ORDER] No se pudo obtener el mapa de orden. Usando fallback vacío.");
        window.v9ExcelOrderMap = new Map();
        return window.v9ExcelOrderMap;
    }

    // Indexar para búsqueda rápida: [hotel][week][empleado] -> orderData
    const index = {};
    rawData.forEach(item => {
        const h = window.normalizeV9Key(item.hotel);
        const w = item.week_start;
        const e = window.normalizeV9Key(item.empleado_id);
        
        if (!index[h]) index[h] = {};
        if (!index[h][w]) index[h][w] = {};
        
        index[h][w][e] = item;
        if (item.empleado_nombre) index[h][w][window.normalizeV9Key(item.empleado_nombre)] = item;
        if (item.display_name) index[h][w][window.normalizeV9Key(item.display_name)] = item;
        if (e === 'emp-0018' || e === 'elena') {
            index[h][w]['emp-0018'] = item;
            index[h][w]['elena'] = item;
        }
        if (e === 'emp-0017' || e === 'sandra') {
            index[h][w]['emp-0017'] = item;
            index[h][w]['sandra'] = item;
        }
        if (e === 'emp-0020' || e === 'marcos') {
            index[h][w]['emp-0020'] = item;
            index[h][w]['marcos'] = item;
        }
        if (e.includes('sanchez') || e.includes('sánchez')) {
            index[h][w]['sergio sanchez'] = item;
            index[h][w]['s. sanchez'] = item;
        }
    });
    
    window.v9ExcelOrderMap = index; // Guardamos la estructura anidada
    console.log(`[V9_ORDER] Mapa indexado: ${rawData.length} entradas.`);
    return index;
};

window.getV9ExcelOrder = (hotel, weekStart, empleado) => {
    if (!window.v9ExcelOrderMap) return null;
    
    const hKey = window.normalizeV9Key(hotel);
    const wKey = weekStart; // ISO YYYY-MM-DD
    const eKey = window.normalizeV9Key(empleado);
    
    const hotelData = window.v9ExcelOrderMap[hKey];
    if (!hotelData) return null;
    
    const weekData = hotelData[wKey];
    if (!weekData) return null;
    
    let item = weekData[eKey];
    if (!item) {
        if (eKey === 'elena') item = weekData['emp-0018'];
        else if (eKey === 'emp-0018') item = weekData['elena'];
        else if (eKey === 'sandra') item = weekData['emp-0017'];
        else if (eKey === 'emp-0017') item = weekData['sandra'];
        else if (eKey.includes('sanchez') || eKey.includes('sánchez')) {
            item = weekData['s. sanchez'] || weekData['sergio sanchez'];
        }
    }
    return item ? item.order : null;
};

window.debugV9OrderLookup = (hotel, weekStart, empleado) => {
    const hKey = window.normalizeV9Key(hotel);
    const wKey = weekStart;
    const eKey = window.normalizeV9Key(empleado);
    
    console.log(`[DEBUG_V9] Lookup: "${hotel}" | "${weekStart}" | "${empleado}"`);
    console.log(`[DEBUG_V9] Keys: h="${hKey}" | w="${wKey}" | e="${eKey}"`);
    
    const hotelData = window.v9ExcelOrderMap ? window.v9ExcelOrderMap[hKey] : null;
    const weekData = hotelData ? hotelData[wKey] : null;
    const item = weekData ? weekData[eKey] : null;
    
    if (weekData) {
        console.log(`[DEBUG_V9] Keys disponibles para esta semana:`, Object.keys(weekData));
    } else {
        console.warn(`[DEBUG_V9] No hay datos para el hotel/semana indicados.`);
    }
    
    if (item) {
        console.log(`[DEBUG_V9] MATCH ENCONTRADO:`, item);
    } else {
        console.error(`[DEBUG_V9] SIN COINCIDENCIA.`);
    }
    
    return item ? item.order : null;
};

// --- FIN V9 HELPERS ---

// --- FIX DATA

// ==========================================
// MÓDULO: ESTADO DE CONEXIÓN SUPABASE
// ==========================================
window.connectionState = {
    status: 'connecting',
    checkedAt: null,
    message: ''
};

window.updateConnectionUI = (status, msg = '') => {
    window.connectionState.status = status;
    window.connectionState.checkedAt = new Date();
    window.connectionState.message = msg;

    const dot = document.getElementById('syncDot');
    const text = document.getElementById('syncText');
    const kpi = document.getElementById('stat-cloud-status');
    const container = document.getElementById('syncStatus');

    if (!dot || !text) return;

    const config = {
        connecting: { color: '#f59e0b', text: 'Conectando...', kpi: '...' },
        connected: { color: '#10b981', text: 'Supabase conectado', kpi: 'Online' },
        error: { color: '#ef4444', text: 'Error de conexión', kpi: 'Offline' },
        unconfigured: { color: '#64748b', text: 'Sin configurar', kpi: 'N/A' }
    };

    const state = config[status] || config.error;
    dot.style.background = state.color;
    text.textContent = state.text;
    if (kpi) {
        kpi.textContent = state.kpi;
        kpi.style.color = state.color;
    }

    if (status === 'error') {
        container.title = msg;
        if (!document.getElementById('btn-retry-conn')) {
            const btn = document.createElement('button');
            btn.id = 'btn-retry-conn';
            btn.innerHTML = '<i class="fas fa-sync-alt"></i>';
            btn.style = 'margin-left:8px; border:none; background:none; color:var(--text-dim); cursor:pointer; font-size:0.7rem;';
            btn.onclick = (e) => {
                e.stopPropagation();
                window.checkSupabaseConnection();
            };
            container.appendChild(btn);
        }
    } else {
        const btn = document.getElementById('btn-retry-conn');
        if (btn) btn.remove();
    }
};

window.checkSupabaseConnection = async () => {
    window.updateConnectionUI('connecting');
    
    const timeout = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Tiempo de espera agotado al conectar con Supabase')), 5000)
    );

    try {
        if (!window.supabase || !window.TurnosDB) {
            throw new Error('Cliente Supabase no inicializado');
        }

        // Prueba real de consulta
        const query = window.supabase.from('empleados').select('count', { count: 'exact', head: true });
        await Promise.race([query, timeout]);
        
        window.updateConnectionUI('connected');
        console.log("[CONN] Supabase conectado correctamente.");
    } catch (err) {
        console.error("[CONN ERROR]", err);
        const isConfigError = err.message.includes('URL') || err.message.includes('Key');
        window.updateConnectionUI(isConfigError ? 'unconfigured' : 'error', err.message);
        
        if (window.addLog) window.addLog(`Fallo de conexión: ${err.message}`, 'error');
    }
};
// Ejecutar una vez al cargar para limpiar el error reportado por el usuario
(async function fixNataliaTypo() {
    try {
        const emps = await window.TurnosDB.getEmpleados();
        window.empleadosGlobales = emps;
        const natalia = emps.find(e => e.nombre === 'Natalia' || e.id === 'Natalia');
        const natalio = emps.find(e => e.nombre === 'Natalio' || e.id === 'Natalio');
        
        if (natalia) {
            console.log("Corrigiendo typo Natalia -> Natalio en empleados...");
            await window.TurnosDB.upsertEmpleado({
                ...natalia,
                nombre: 'Natalio',
                id_interno: natalia.id_interno || natalia.id
            });
            
            // MIGRACIÓN DE EVENTOS: Renombrar en eventos donde aparezca como empleado o sustituto
            const events = await window.TurnosDB.fetchEventos("2024-01-01", "2026-12-31");
            const toUpdate = events.filter(ev => ev.empleado_id === 'Natalia' || ev.empleado_destino_id === 'Natalia');
            if (toUpdate.length > 0) {
                console.log(`Actualizando ${toUpdate.length} eventos de Natalia -> Natalio...`);
                for (const ev of toUpdate) {
                    const updated = { ...ev };
                    if (ev.empleado_id === 'Natalia') updated.empleado_id = 'Natalio';
                    if (ev.empleado_destino_id === 'Natalia') updated.empleado_destino_id = 'Natalio';
                    await window.TurnosDB.upsertEvento(updated);
                }
            }
        }
    } catch(e) { console.warn("Error en auto-fix Natalia:", e); }
})();

window._editingVacationPeriod = null;
window._visibleVacationPeriods = window._visibleVacationPeriods || [];

window.renderVacations = async () => {
    try {
    const area = $('#vacations-content');
    if (!area) return;
    area.innerHTML = '<div style="padding:4rem; text-align:center; opacity:0.5;"><i class="fas fa-spinner fa-spin"></i> Cargando vacaciones premium...</div>';
    
        const [employees, hotels] = await Promise.all([
            window.TurnosDB.getEmpleados(),
            window.TurnosDB.getHotels()
        ]);

        const hotel = $('#vacHotel')?.value || 'all';
        const emp = $('#vacEmp')?.value || 'all';
        const selectedYear = Number($('#vacYear')?.value || new Date().getFullYear());
        const status = $('#vacStatus')?.value || 'pending';
        const start = `${selectedYear}-01-01`;
        const end = `${selectedYear}-12-31`;
        const todayKey = new Date().toISOString().split('T')[0];

        // Fetch de eventos tipo VAC
        const eventos = await window.TurnosDB.fetchEventos(start, end);
        const ESTADO_EXCLUIDO = /^(anulad|rechazad|cancelad)/i;
        
        const vacEventos = eventos.filter(ev => 
            String(ev.tipo || '').toUpperCase().startsWith('VAC') && 
            !ESTADO_EXCLUIDO.test(ev.estado || '')
        );

        // Mapear a periodos
        const bajaFechasPorEmp = {};
        eventos.forEach(ev => {
            if (String(ev.tipo || '').toUpperCase().includes('BAJA') && !ESTADO_EXCLUIDO.test(ev.estado || '')) {
                const titularId = ev.empleado_id;
                if (typeof window.isTitularOfAbsence === 'function' && window.isTitularOfAbsence(ev, titularId)) {
                    if (!bajaFechasPorEmp[titularId]) bajaFechasPorEmp[titularId] = new Set();
                    const bStart = new Date(ev.fecha_inicio + 'T12:00:00');
                    const bEnd = new Date((ev.fecha_fin || ev.fecha_inicio) + 'T12:00:00');
                    for (let d = new Date(bStart); d <= bEnd; d.setDate(d.getDate() + 1)) {
                        bajaFechasPorEmp[titularId].add(d.toISOString().split('T')[0]);
                    }
                }
            }
        });

        const groupedVacs = window.groupConsecutiveEvents(vacEventos);
        const allPeriods = groupedVacs.map(ev => {
            let diasNoComputablesBaja = 0;
            const pStart = new Date(ev.fecha_inicio + 'T12:00:00');
            const pEnd = new Date((ev.fecha_fin || ev.fecha_inicio) + 'T12:00:00');
            const empId = ev.empleado_id;
            const setBajas = bajaFechasPorEmp[empId];
            
            for (let d = new Date(pStart); d <= pEnd; d.setDate(d.getDate() + 1)) {
                if (setBajas && setBajas.has(d.toISOString().split('T')[0])) {
                    diasNoComputablesBaja++;
                }
            }
            
            const days = Math.max(1, Math.round((pEnd - pStart) / 86400000) + 1);
            const diasComputables = days - diasNoComputablesBaja;

            const opStatus = window.getVacationOperationalStatus({ estado: ev.estado, fecha_inicio: ev.fecha_inicio, fecha_fin: ev.fecha_fin }, {
                todayISO: todayKey,
                totalDays: days,
                computables: diasComputables,
                noComputables: diasNoComputablesBaja
            });

            return {
                id:        ev.id,
                ids:       ev.ids || [ev.id],
                isGroup:   ev.isGroup || false,
                empId:     empId,
                hotel:     ev.hotel_origen || ev.payload?.hotel_id || 'General',
                start:     ev.fecha_inicio,
                end:       ev.fecha_fin || ev.fecha_inicio,
                days:      days,
                diasNoComputablesBaja: diasNoComputablesBaja,
                diasComputables: diasComputables,
                sustituto: ev.empleado_destino_id || ev.payload?.sustituto || '',
                estado:    ev.estado || 'activo',
                opStatus:  opStatus
            };
        });

        // Filtrado local
        let visible = allPeriods.filter(p => {
            if (hotel !== 'all' && p.hotel !== hotel) return false;
            if (emp !== 'all' && p.empId !== emp) return false;
            if (status === 'pending') return ['Pendiente', 'En curso'].includes(p.opStatus.label);
            if (status === 'past') return ['Consumida', 'No computable baja/IT'].includes(p.opStatus.label) && p.end < todayKey;
            if (status === 'cancelled') return p.opStatus.label === 'Anulada';
            return true;
        });
        visible.sort((a,b) => a.start.localeCompare(b.start));
        window._visibleVacationPeriods = visible;

        // Renderizado de UI
        const years = [];
        const currentYear = new Date().getFullYear();
        for(let y=currentYear-1; y<=currentYear+2; y++) years.push(y);

        const totalDiasNaturalesBrutos = visible.reduce((sum, p) => sum + p.days, 0);
        const totalNoComputables = visible.reduce((sum, p) => sum + p.diasNoComputablesBaja, 0);
        const totalDiasComputables = visible.reduce((sum, p) => sum + p.diasComputables, 0);

        area.innerHTML = `
            <!-- ALTA FORM -->
            <section class="glass-panel" style="padding:12px 18px; margin-bottom:12px; border:1px solid var(--border); border-radius:12px;">
                <div style="display:flex; justify-content:space-between; gap:12px; align-items:center; flex-wrap:wrap; margin-bottom:10px;">
                    <h2 id="vacFormTitle" style="margin:0; font-size:1rem;">Alta de vacaciones</h2>
                    <div id="vacFormStatus" style="font-size:0.8rem;"></div>
                </div>
                <form id="vacCreateForm" style="display:grid; grid-template-columns:repeat(6, minmax(140px, 1fr)); gap:12px; align-items:end;" onsubmit="window.saveVacation(event)">
                    <label class="form-label-premium">Empleado
                        <select id="newVacEmp" class="btn-premium" required onchange="window.syncVacationFormHotel()"></select>
                    </label>
                    <label class="form-label-premium">Hotel
                        <select id="newVacHotel" class="btn-premium" required></select>
                    </label>
                    <label class="form-label-premium">Rango de Vacaciones
                        <input id="newVacRange" type="text" placeholder="Seleccionar periodo..." class="btn-premium" readonly style="width:240px; cursor:pointer;">
                        <input id="newVacStart" type="hidden">
                        <input id="newVacEnd" type="hidden">
                    </label>
                    <label class="form-label-premium">Sustituto
                        <select id="newVacSub" class="btn-premium"></select>
                    </label>
                    <div style="display:flex; gap:5px;">
                        <button id="btnCreateVac" class="btn-publish-premium" type="submit" style="flex:1; margin:0;">Guardar</button>
                        <button id="btnCancelEditVac" class="btn-premium" type="button" style="display:none; padding:10px;" onclick="window.resetVacationForm()">✖</button>
                    </div>
                </form>
            </section>

            <!-- FILTROS -->
            <section class="glass-panel" style="padding:10px 18px; margin-bottom:12px; border:1px solid var(--border); border-radius:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                    <div>
                        <h2 style="margin:0; font-size:1rem;">Gestión anual de vacaciones</h2>
                    </div>
                    <div class="header-controls" style="display:flex; gap:8px;">
                        <select id="vacHotel" class="btn-premium" onchange="window.renderVacations()">
                            <option value="all">Todos los Hoteles</option>
                            ${hotels.map(h => `<option value="${h}" ${hotel === h ? 'selected' : ''}>${h}</option>`).join('')}
                        </select>
                        <select id="vacEmp" class="btn-premium" onchange="window.renderVacations()">
                            <option value="all">Todos los Empleados</option>
                            ${employees.map(e => `<option value="${e.id}" ${emp === e.id ? 'selected' : ''}>${e.nombre || e.id}</option>`).join('')}
                        </select>
                        <select id="vacYear" class="btn-premium" onchange="window.renderVacations()">
                            ${years.map(y => `<option value="${y}" ${selectedYear === y ? 'selected' : ''}>${y}</option>`).join('')}
                        </select>
                        <select id="vacStatus" class="btn-premium" onchange="window.renderVacations()">
                            <option value="pending" ${status === 'pending' ? 'selected' : ''}>Pendientes / Actuales</option>
                            <option value="past" ${status === 'past' ? 'selected' : ''}>Finalizadas</option>
                            <option value="cancelled" ${status === 'cancelled' ? 'selected' : ''}>Anuladas</option>
                            <option value="all" ${status === 'all' ? 'selected' : ''}>Todas</option>
                        </select>
                    </div>
                </div>
            </section>

            <!-- KPIs -->
            <div style="display:grid; grid-template-columns:repeat(4, minmax(150px, 1fr)); gap:12px; margin-bottom:14px;">
                <div class="glass-panel" style="padding:16px; border:1px solid var(--border); border-radius:15px;">
                    <div style="font-size:0.7rem; color:var(--text-dim); font-weight:800; text-transform:uppercase;">Periodos</div>
                    <div style="font-size:2rem; font-weight:900; margin-top:4px;">${visible.length}</div>
                </div>
                <div class="glass-panel" style="padding:16px; border:1px solid var(--border); border-radius:15px;">
                    <div style="font-size:0.7rem; color:var(--text-dim); font-weight:800; text-transform:uppercase;">Días naturales brutos</div>
                    <div style="font-size:2rem; font-weight:900; margin-top:4px;">${totalDiasNaturalesBrutos}</div>
                </div>
                <div class="glass-panel" style="padding:16px; border:1px solid var(--border); border-radius:15px;">
                    <div style="font-size:0.7rem; color:var(--text-dim); font-weight:800; text-transform:uppercase;">Días Computables</div>
                    <div style="font-size:2rem; font-weight:900; margin-top:4px; color:#10b981;">${totalDiasComputables}</div>
                </div>
                <div class="glass-panel" style="padding:16px; border:1px solid var(--border); border-radius:15px;">
                    <div style="font-size:0.7rem; color:var(--text-dim); font-weight:800; text-transform:uppercase;">No computables baja/IT</div>
                    <div style="font-size:2rem; font-weight:900; margin-top:4px; color:#ef4444;">${totalNoComputables}</div>
                </div>
            </div>

            <!-- TABLA -->
            <div class="glass-panel" style="padding:0; overflow:hidden; border-radius:15px; border:1px solid var(--border);">
                <table class="preview-table" style="width:100%; border-collapse:collapse;">
                    <thead>
                        <tr style="background:var(--bg3);">
                            <th style="padding:1rem; text-align:left; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Empleado</th>
                            <th style="padding:1rem; text-align:left; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Hotel</th>
                            <th style="padding:1rem; text-align:left; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Sustituto</th>
                            <th style="padding:1rem; text-align:center; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Estado</th>
                            <th style="padding:1rem; text-align:center; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Situación</th>
                            <th style="padding:1rem; text-align:center; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Periodo / Duración</th>
                            <th style="padding:1rem; text-align:center; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${visible.map((p, idx) => `
                            <tr style="border-top:1px solid var(--border);">
                                <td style="padding:1rem; font-weight:700; color:var(--accent);">${p.empId}</td>
                                <td style="padding:1rem; font-size:0.85rem;">${p.hotel}</td>
                                <td style="padding:1rem; font-size:0.85rem; color:var(--text-dim);">${p.sustituto || '—'}</td>
                                <td style="padding:1rem; text-align:center;">
                                    <span class="el-pill el-type-${p.opStatus.cls}" style="padding:4px 10px; border-radius:8px; font-weight:800; font-size:0.65rem; text-transform:uppercase;">${p.opStatus.label}</span>
                                </td>
                                <td style="padding:1rem; text-align:center;">
                                    ${p.opStatus.label === 'Anulada' ? '<span style="color:var(--text-dim); font-size:0.6rem;">—</span>' : (
                                        p.diasNoComputablesBaja === p.days && p.days > 0
                                        ? '<span style="background:rgba(239,68,68,0.1); color:#ef4444; padding:4px 10px; border-radius:8px; font-weight:800; font-size:0.6rem;">SUSPENDIDA POR BAJA</span>'
                                        : p.diasNoComputablesBaja > 0 
                                            ? '<span style="background:rgba(245,158,11,0.1); color:#f59e0b; padding:4px 10px; border-radius:8px; font-weight:800; font-size:0.6rem;">PARCIAL BAJA/IT</span><br><span style="color:var(--text-dim); font-size:0.6rem; margin-top:4px; display:inline-block;">' + (p.end >= todayKey ? (p.start <= todayKey ? 'EN CURSO' : 'PRÓXIMA/FUTURA') : 'FINALIZADA') + '</span>'
                                            : '<span style="color:var(--text-dim); font-size:0.6rem;">' + (p.end >= todayKey ? (p.start <= todayKey ? 'EN CURSO' : 'PRÓXIMA/FUTURA') : 'FINALIZADA') + '</span>'
                                    )}
                                </td>
                                <td style="padding:1rem; text-align:center;">
                                    <div style="font-weight:700;">${window.fmtDateLegacy(p.start)} — ${window.fmtDateLegacy(p.end)}</div>
                                    <div style="font-size:0.65rem; color:var(--text-dim); margin-top:4px; font-weight:700;">
                                        ${p.diasNoComputablesBaja > 0 
                                            ? `${p.diasComputables} días computables · <span style="color:#ef4444;">${p.diasNoComputablesBaja} no computables por baja/IT</span>` 
                                            : `${p.days} DÍAS NATURALES`
                                        }
                                    </div>
                                </td>
                                <td style="padding:1rem; text-align:center;">
                                    <button class="btn-premium" onclick="window.editVacationByIndex(${idx})" style="padding:5px 10px; font-size:0.7rem;">Gestionar</button>
                                    <button class="btn-premium" onclick="window.cancelVacationGroup(${idx})" style="padding:5px 10px; font-size:0.7rem; color:var(--danger);">Anular</button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;

        // Llenar selects del form
        const newVacEmp = $('#newVacEmp');
        const newVacHotel = $('#newVacHotel');
        const newVacSub = $('#newVacSub');
        if (newVacEmp) {
            newVacEmp.innerHTML = `<option value="" disabled selected>Seleccionar empleado...</option>` + 
                employees.map(e => `<option value="${e.id}">${e.nombre || e.id}</option>`).join('');
        }
        if (newVacHotel) {
            newVacHotel.innerHTML = `<option value="" disabled selected>Hotel...</option>` + 
                hotels.map(h => `<option value="${h}">${h}</option>`).join('');
        }
        window.syncVacationFormHotel();

        // Inicializar Flatpickr para el rango con estilo premium
        flatpickr("#newVacRange", {
            mode: "range",
            dateFormat: "Y-m-d",
            altInput: true,
            altFormat: "d/m/y",
            locale: "es",
            monthSelectorType: "static",
            animate: true,
            onClose: (selectedDates) => {
                if (selectedDates.length === 2) {
                    $('#newVacStart').value = window.isoDate(selectedDates[0]);
                    $('#newVacEnd').value = window.isoDate(selectedDates[1]);
                } else {
                    $('#newVacStart').value = "";
                    $('#newVacEnd').value = "";
                }
            }
        });

    } catch (e) { 
        console.error(e);
        area.innerHTML = '<div style="color:var(--danger); padding:2rem;">Error: ' + e.message + '</div>'; 
    }
};

window.syncVacationFormHotel = async () => {
    const empId = $('#newVacEmp')?.value;
    if (!empId) return;
    const emps = await window.TurnosDB.getEmpleados();
    const profile = emps.find(e => e.id === empId);
    if (profile?.hotel_id && $('#newVacHotel')) $('#newVacHotel').value = profile.hotel_id;

    const subSelect = $('#newVacSub');
    if (subSelect) {
        subSelect.innerHTML = `<option value="">Sin sustituto asignado</option>` + 
            emps.filter(e => e.id !== empId).map(e => `<option value="${e.id}">${e.nombre || e.id}</option>`).join('');
    }
};

window.saveVacation = async (e) => {
    e.preventDefault();
    const btn = $('#btnCreateVac');
    const form = $('#vacCreateForm');
    const statusBox = $('#vacFormStatus');
    
    try {
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        
        const payload = {
            tipo: 'VAC',
            empleado_id: $('#newVacEmp').value,
            hotel_origen: $('#newVacHotel').value,
            fecha_inicio: $('#newVacStart').value,
            fecha_fin: $('#newVacEnd').value,
            empleado_destino_id: $('#newVacSub').value || null,
            estado: 'activo'
        };

        if (!payload.fecha_inicio || !payload.fecha_fin) {
            alert("Por favor, selecciona un rango de fechas válido en el calendario.");
            return;
        }

        if (payload.empleado_destino_id) {
            const allEmps = window.empleadosGlobales || [];
            const subEmp = allEmps.find(emp => emp.id === payload.empleado_destino_id || emp.nombre === payload.empleado_destino_id);
            if (subEmp && window.TurnosRules?.isEmployeeTerminated && window.TurnosRules.isEmployeeTerminated(subEmp, payload.fecha_fin)) {
                alert(`El sustituto seleccionado (${subEmp.nombre || subEmp.id}) cesó en la empresa con fecha ${subEmp.fecha_baja}. No se le pueden asignar sustituciones en fechas posteriores a su cese.`);
                btn.disabled = false;
                btn.textContent = 'Guardar';
                return;
            }
        }

        if (window._editingVacationPeriod?.ids && window._editingVacationPeriod.ids.length > 0) {
            for (const id of window._editingVacationPeriod.ids) {
                await window.TurnosDB.anularEvento(id);
            }
        } else if (window._editingVacationPeriod?.id) {
            await window.TurnosDB.anularEvento(window._editingVacationPeriod.id);
        }

        await window.TurnosDB.upsertEvento(payload);
        if (window.invalidatePreviewSnapshotCache) window.invalidatePreviewSnapshotCache('vacation-saved');
        
        statusBox.innerHTML = '<span style="color:#10b981;">✓ Vacaciones guardadas</span>';
        window.resetVacationForm();
        await window.renderVacations();

        // --- BLOQUE E: ACCIONES RÁPIDAS ---
        const quickActions = $('#dashboard-quick-actions');
        if (quickActions) {
            quickActions.innerHTML = `
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap:15px;">
                    <button class="btn-premium" onclick="window.switchSection('excel')" style="height:100px; flex-direction:column; gap:8px;"><i class="fas fa-file-excel fa-2x"></i><span>Gestión Excel</span></button>
                    <button class="btn-premium" onclick="window.switchSection('preview')" style="height:100px; flex-direction:column; gap:8px;"><i class="fas fa-calendar-alt fa-2x"></i><span>Vista Previa</span></button>
                    <button class="btn-premium" onclick="window.switchSection('employees')" style="height:100px; flex-direction:column; gap:8px;"><i class="fas fa-users fa-2x"></i><span>Empleados</span></button>
                    <button class="btn-premium" onclick="window.open('https://cumbriaspahotel.github.io/Turnos-new/', '_blank', 'noopener,noreferrer')" style="height:100px; flex-direction:column; gap:8px; background:var(--accent); color:white;"><i class="fas fa-external-link-alt fa-2x"></i><span>Vista Pública</span></button>
                </div>
            `;
        }
    } catch (err) {
        statusBox.innerHTML = `<span style="color:var(--danger);">Error: ${err.message}</span>`;
    } finally {
        btn.disabled = false;
        btn.textContent = window._editingVacationPeriod ? 'Actualizar' : 'Guardar';
    }
};

window.editVacationByIndex = async (idx) => {
    const p = (window._visibleVacationPeriods || [])[idx];
    if (!p) return;
    window._editingVacationPeriod = p;
    
    $('#newVacEmp').value = p.empId;
    await window.syncVacationFormHotel(); // Esperar a que se cargue el select de sustitutos
    
    $('#newVacHotel').value = p.hotel;
    $('#newVacStart').value = p.start;
    $('#newVacEnd').value = p.end;
    $('#newVacSub').value = p.sustituto || '';
    
    // Sincronizar Flatpickr
    const fp = document.querySelector("#newVacRange")?._flatpickr;
    if (fp) fp.setDate([p.start, p.end]);
    
    $('#vacFormTitle').textContent = `Editando vacaciones de ${p.empId}`;
    $('#btnCreateVac').textContent = 'Actualizar';
    const cancelBtn = $('#btnCancelEditVac');
    if (cancelBtn) cancelBtn.style.display = 'block';
    window.scrollTo({ top: 0, behavior: 'smooth' });
};

window.resetVacationForm = () => {
    window._editingVacationPeriod = null;
    $('#vacCreateForm')?.reset();
    if ($('#newVacStart')) $('#newVacStart').value = '';
    if ($('#newVacEnd')) $('#newVacEnd').value = '';
    const fp = document.querySelector("#newVacRange")?._flatpickr;
    if (fp) fp.clear();
    const title = $('#vacFormTitle');
    if (title) title.textContent = 'Alta de vacaciones';
    const btn = $('#btnCreateVac');
    if (btn) btn.textContent = 'Guardar';
    const cancelBtn = $('#btnCancelEditVac');
    if (cancelBtn) cancelBtn.style.display = 'none';
};

window.cancelVacationByIndex = async (idx) => {
    const p = (window._visibleVacationPeriods || [])[idx];
    if (!p || !confirm(`¿Anular las vacaciones de ${p.empId}?`)) return;
    try {
        if (p.ids && p.ids.length > 0) {
            for (const id of p.ids) {
                await window.TurnosDB.anularEvento(id);
            }
        } else if (p.id) {
            await window.TurnosDB.anularEvento(p.id);
        } else {
            await window.TurnosDB.deleteVacacionesPeriodo({ empleado_id: p.empId, fecha_inicio: p.start, fecha_fin: p.end });
        }
        await window.renderVacations();
    } catch (e) { alert('Error: ' + e.message); }
};

// --- BAJAS ---

window.renderBajas = async () => {
    try {
    const area = $('#absences-content');
    if (!area) return;
    area.innerHTML = '<div style="padding:4rem; text-align:center; opacity:0.5;"><i class="fas fa-spinner fa-spin"></i> Cargando ausencias premium...</div>';
    
        const hotel  = $('#bjHotel')?.value  || 'all';
        const emp    = $('#bjEmp')?.value    || 'all';
        const status = $('#bjStatus')?.value || 'all';
        const range  = $('#bjRange')?.value  || '';
        
        const now = new Date();
        const isoNow = window.isoDate(now);

        let start = null, end = null;
        if (range.includes(' a ')) [start, end] = range.split(' a ');
        
        // POR DEFECTO: SI NO HAY RANGO, MOSTRAR DESDE HOY
        if (!range && status === 'all') {
            start = isoNow;
        }

        let rawData = await window.TurnosDB.fetchBajasPermisos({
            hotel: hotel !== 'all' ? hotel : null,
            empleado: emp !== 'all' ? emp : null,
            estadoFiltro: status,
            fechaInicio: start,
            fechaFin: end
        });
        const data = window.groupConsecutiveEvents(rawData);

        // Llenar filtros del header si existen
        const hotelSelect = $('#bjHotel');
        const empSelect = $('#bjEmp');
        if (hotelSelect && empSelect && hotelSelect.options.length <= 1) {
            const [hotels, employees] = await Promise.all([window.TurnosDB.getHotels(), window.TurnosDB.getEmpleados()]);
            hotelSelect.innerHTML = `<option value="all">Todos los Hoteles</option>` + hotels.map(h => `<option value="${h}">${h}</option>`).join('');
            empSelect.innerHTML = `<option value="all">Todos los Empleados</option>` + employees.map(e => `<option value="${e.id}">${e.nombre || e.id}</option>`).join('');

            // Init flatpickr for range
            if (window.flatpickr) {
                window.flatpickr("#bjRange", {
                    mode: "range", dateFormat: "Y-m-d",
                    locale: "es",
                    onChange: () => window.renderBajas()
                });
            }
        }

        if (data.length === 0) {
            area.innerHTML = '<div style="padding:4rem; text-align:center; opacity:0.5;">No hay registros de bajas o permisos.</div>';
            return;
        }

        data.sort((a,b) => b.fecha_inicio.localeCompare(a.fecha_inicio));

        area.innerHTML = `
            <div class="glass-panel" style="padding:0; overflow:hidden; border-radius:15px; border:1px solid var(--border);">
                <table class="preview-table" style="width:100%; border-collapse:collapse;">
                    <thead>
                        <tr style="background:var(--bg3);">
                            <th style="padding:1rem; text-align:left; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Tipo</th>
                            <th style="padding:1rem; text-align:left; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Empleado</th>
                            <th style="padding:1rem; text-align:left; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Hotel</th>
                            <th style="padding:1rem; text-align:center; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Periodo</th>
                            <th style="padding:1rem; text-align:left; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Sustituto</th>
                            <th style="padding:1rem; text-align:center; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Estado</th>
                            <th style="padding:1rem; text-align:center; font-size:0.7rem; color:var(--text-dim); text-transform:uppercase;">Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${data.map(b => `
                            <tr style="border-top:1px solid var(--border);">
                                <td style="padding:1rem;">
                                    <span style="background:${b.tipo.includes('BAJA') ? 'rgba(239,68,68,0.1)' : 'rgba(139,92,246,0.1)'}; color:${b.tipo.includes('BAJA') ? '#f87171' : '#a78bfa'}; padding:4px 10px; border-radius:8px; font-weight:800; font-size:0.6rem;">
                                        ${b.tipo}
                                    </span>
                                </td>
                                <td style="padding:1rem; font-weight:700;">${b.empleado_id}</td>
                                <td style="padding:1rem; font-size:0.85rem; color:var(--text-dim);">${b.hotel_origen || 'General'}</td>
                                <td style="padding:1rem; text-align:center;">
                                    <div style="font-weight:600;">${window.fmtDateLegacy(b.fecha_inicio)} — ${window.fmtDateLegacy(b.fecha_fin || b.fecha_inicio)}</div>
                                    <div style="font-size:0.65rem; color:var(--text-dim); margin-top:4px; font-weight:700;">${Math.round((new Date((b.fecha_fin || b.fecha_inicio) + 'T12:00:00') - new Date(b.fecha_inicio + 'T12:00:00')) / 86400000) + 1} DÍAS ${b.isGroup ? '(Agrupados)' : 'NATURALES'}</div>
                                </td>
                                <td style="padding:1rem; font-size:0.85rem;">${b.empleado_destino_id || '—'}</td>
                                <td style="padding:1rem; text-align:center;">
                                    <span style="background:${b.estado === 'anulado' ? 'rgba(239,68,68,0.1)' : 'rgba(16,185,129,0.1)'}; color:${b.estado === 'anulado' ? '#ef4444' : '#10b981'}; padding:4px 10px; border-radius:8px; font-weight:800; font-size:0.6rem;">
                                        ${(b.estado || 'activo').toUpperCase()}
                                    </span>
                                </td>
                                <td style="padding:1rem; text-align:center;">
                                    <button class="btn-premium" onclick="window.manageBajaGroup('${b.id}', ${JSON.stringify(b.ids || [b.id])})" style="padding:5px 10px; font-size:0.7rem;">Gestionar</button>
                                </td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    } catch (e) { area.innerHTML = '<div style="color:red; padding:2rem;">Error: ' + e.message + '</div>'; }
};

window.editBajaPeriod = async (id) => {
    try {
        const data = await window.TurnosDB.fetchEventos(); // Usamos fetchEventos general para máxima compatibilidad
        const match = data.find(b => String(b.id) === String(id));
        if (!match) return alert('No se encontró el registro: ' + id);

        _editingBajaData = match;
        $('#modalTitle').innerText = 'Gestionar Baja / Permiso';
        $('#btnDeleteBaja').style.display = 'block';

        // Llenar empleados y hoteles si no están listos
        const [hotels, emps] = await Promise.all([window.TurnosDB.getHotels(), window.TurnosDB.getEmpleados()]);
        $('#mbHotel').innerHTML = `<option value="" disabled>Seleccionar hotel...</option>` + hotels.map(h => `<option value="${h}" ${h === match.hotel_origen ? 'selected' : ''}>${h}</option>`).join('');
        $('#mbEmp').innerHTML = `<option value="" disabled>Seleccionar empleado...</option>` + emps.map(e => `<option value="${e.id}" ${e.id === match.empleado_id ? 'selected' : ''}>${e.nombre || e.id}</option>`).join('');
        $('#mbSustituto').innerHTML = `<option value="">Sin sustituto asignado</option>` + emps.map(e => `<option value="${e.id}" ${e.id === match.empleado_destino_id ? 'selected' : ''}>${e.nombre || e.id}</option>`).join('');

        $('#mbTipo').value = match.tipo;
        $('#mbDateStart').value = match.fecha_inicio;
        $('#mbDateEnd').value = match.fecha_fin || match.fecha_inicio;
        $('#mbObs').value = match.observaciones || '';

        $('#modalBaja').style.display = 'flex';
    } catch (err) {
        alert('Error al cargar registro: ' + err.message);
    }
};

window.deleteCurrentPeriod = async () => {
    if (!_editingBajaData?.id) return;
    if (!confirm('¿Seguro que deseas eliminar permanentemente este registro?')) return;
    
    const btn = $('#btnDeleteBaja');
    try {
        btn.disabled = true;
        btn.textContent = 'Eliminando...';
        await window.TurnosDB.anularEvento(_editingBajaData.id);
        window.closeBajaPermisoModal();
        await window.renderBajas();
    } catch (e) { 
        alert('Error: ' + e.message); 
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Eliminar este registro';
        }
    }
};
// ==========================================
// 1. NUCLEO Y CONFIGURACION GLOBAL
// ==========================================
window.parsedData = null;
// (Utilidades movidas al inicio del archivo)

window.cleanLogText = (value) => String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

window.DEBUG_MODE = false;

// --- NAVEGACIÓN ---
window.switchSection = (id) => {
    // Alias de navegación
    const aliases = {
        'control': 'home', 'panel-control': 'home', 'dashboard': 'home',
        'gestion-excel': 'excel',
        'vista-previa': 'preview',
        'empleados': 'employees',
        'cambios-turno': 'changes',
        'vacaciones': 'vacations',
        'bajas-permisos': 'bajas', 'leaves': 'bajas',
        'solicitudes': 'requests',
        'configuracion': 'config', 'settings': 'config'
    };
    const targetId = aliases[id] || id;

    console.log(`[NAV] Cambiando a sección: ${targetId} (original: ${id})`);
    const sections = document.querySelectorAll('.section');
    const menuItems = document.querySelectorAll('.menu-item');
    
    sections.forEach(s => s.classList.remove('active'));
    menuItems.forEach(m => m.classList.remove('active'));

    const targetSec = document.getElementById(`section-${targetId}`);
    if (targetSec) {
        targetSec.classList.add('active');
    } else {
        console.warn(`[NAV] Sección section-${targetId} no encontrada en el DOM`);
    }

    // Activar el botón correspondiente en el sidebar
    const targetBtn = Array.from(menuItems).find(m => {
        const onClick = m.getAttribute('onclick') || '';
        return onClick.includes(`'${id}'`) || onClick.includes(`"${id}"`) || onClick.includes(`'${targetId}'`) || onClick.includes(`"${targetId}"`);
    });
    if (targetBtn) targetBtn.classList.add('active');

    if (targetId === 'home') window.renderDashboard?.();
    if (targetId === 'excel') window.renderExcelView?.();
    if (targetId === 'preview') window.renderPreview?.();
    if (targetId === 'employees') window.populateEmployees?.();
    if (targetId === 'horarios') window.renderHorariosSection?.();
    if (targetId === 'changes') window.renderChanges?.();
    if (targetId === 'requests') window.renderRequests?.();
    if (targetId === 'vacations') window.renderVacations?.();
    if (targetId === 'bajas') window.renderBajas?.();
};

window.renderHorariosSection = async () => {
    try {
        const saved = JSON.parse(localStorage.getItem('turnos_horarios_config') || '{}');
        const tpInput = document.getElementById('cfg-horario-tp');
        const mInput = document.getElementById('cfg-horario-m');
        const tInput = document.getElementById('cfg-horario-t');
        const nInput = document.getElementById('cfg-horario-n');
        
        if (tpInput && saved.p) tpInput.value = saved.p;
        if (mInput && saved.m) mInput.value = saved.m;
        if (tInput && saved.t) tInput.value = saved.t;
        if (nInput && saved.n) nInput.value = saved.n;

        // Poblar selects de hoteles y empleados para asignación rápida diaria
        const [hotels, emps] = await Promise.all([
            window.TurnosDB.getHotels(),
            window.empleadosGlobales || window.TurnosDB.getEmpleados()
        ]);

        const hotelSel = document.getElementById('horarioModHotel');
        const empSel = document.getElementById('horarioModEmp');
        const fechaInput = document.getElementById('horarioModFecha');

        if (hotelSel) {
            const previousHotel = window._editingCustomHorarioEventId ? hotelSel.value : '';
            hotelSel.innerHTML = `<option value="">Selecciona hotel...</option>` + (hotels || []).map(h => `<option value="${escapeHtml(h)}">${escapeHtml(h)}</option>`).join('');
            hotelSel.value = previousHotel;
        }
        if (empSel) {
            const previousEmp = window._editingCustomHorarioEventId ? empSel.value : '';
            const empsSorted = [...(emps || [])].sort((a,b) => (a.nombre || '').localeCompare(b.nombre || ''));
            empSel.innerHTML = `<option value="">Selecciona empleado...</option>` + empsSorted.map(e => `<option value="${e.id}">${escapeHtml(e.nombre)} [${escapeHtml(e.id_interno || e.id)}]</option>`).join('');
            empSel.value = previousEmp;
        }
        if (fechaInput && !fechaInput.value) {
            fechaInput.value = window.isoDate(new Date());
        }

        // Cargar tabla de horarios personalizados asignados
        await window.renderCustomHorariosList(emps);
    } catch (e) {
        console.error('[HORARIOS_SECTION_ERROR]', e);
    }
};

window.renderCustomHorariosList = async (empsList) => {
    const listBody = document.getElementById('horarios-list-body');
    if (!listBody) return;

    try {
        const empsMap = new Map();
        (empsList || window.empleadosGlobales || []).forEach(e => {
            empsMap.set(String(e.id), e.nombre);
            if (e.id_interno) empsMap.set(String(e.id_interno), e.nombre);
        });

        // Obtener eventos con horario personalizado
        const eventos = await window.TurnosDB.fetchEventos();
        const activeEvents = (eventos || []).filter(ev => {
            if (window.normalizeEstado(ev.estado) === 'anulado') return false;
            return !!(ev.payload?.horario || ev.horario || (ev.observaciones && ev.observaciones.startsWith('Horario:')));
        });

        // Deduplicar eventos con horario personalizado usando la identidad canónica del empleado y fecha normalizada
        const eventsByEmpDate = new Map();
        const duplicatesToAnnul = [];

        activeEvents.forEach(ev => {
            const empId = ev.empleado_id || ev.payload?.empleado_id;
            const canonicalId = window.ShiftResolver?.getCanonicalEmployeeId ? window.ShiftResolver.getCanonicalEmployeeId(empId) : window.normalizeId(empId);
            const fechaNorm = window.normalizeDate ? window.normalizeDate(ev.fecha_inicio || ev.fecha) : (ev.fecha_inicio || ev.fecha);
            const key = `${canonicalId}_${fechaNorm}`;

            if (!eventsByEmpDate.has(key)) {
                eventsByEmpDate.set(key, ev);
            } else {
                const prev = eventsByEmpDate.get(key);
                const isNewer = (ev.created_at && prev.created_at) 
                    ? new Date(ev.created_at) > new Date(prev.created_at)
                    : String(ev.id) > String(prev.id);

                if (isNewer) {
                    duplicatesToAnnul.push(prev.id);
                    eventsByEmpDate.set(key, ev);
                } else {
                    duplicatesToAnnul.push(ev.id);
                }
            }
        });

        // Anular inmediatamente cualquier duplicado antiguo detectado en Supabase
        if (duplicatesToAnnul.length > 0) {
            await Promise.all(duplicatesToAnnul.map(id => 
                window.supabase.from('eventos_cuadrante').update({ estado: 'anulado' }).eq('id', id)
            ));
        }

        const customEvents = Array.from(eventsByEmpDate.values());

        if (!customEvents.length) {
            listBody.innerHTML = '<tr><td colspan="6" style="padding:20px; text-align:center; color:var(--text-dim); font-size:0.8rem;">No hay horarios personalizados registrados actualmente.</td></tr>';
            return;
        }

        customEvents.sort((a, b) => String(b.fecha_inicio || b.fecha || '').localeCompare(String(a.fecha_inicio || a.fecha || '')));

        listBody.innerHTML = customEvents.map(ev => {
            const empId = ev.empleado_id || ev.payload?.empleado_id;
            const empNombre = empsMap.get(String(empId)) || empId || 'Desconocido';
            const fecha = ev.fecha_inicio || ev.fecha || '—';
            const hotel = ev.hotel_origen || ev.hotel_destino || ev.hotel_id || '—';
            const turno = ev.turno_nuevo || ev.payload?.destino || ev.payload?.turno || 'Turno';
            const customHorario = ev.payload?.horario || ev.horario || (ev.observaciones ? ev.observaciones.replace('Horario:', '').trim() : '—');
            const safeEvId = escapeHtml(ev.id);

            return `
                <tr style="border-bottom:1px solid var(--border);">
                    <td style="padding:10px 12px; font-weight:800; font-size:0.8rem;">${escapeHtml(fecha)}</td>
                    <td style="padding:10px 12px; font-size:0.8rem;">${escapeHtml(hotel)}</td>
                    <td style="padding:10px 12px; font-weight:700; font-size:0.8rem;">${escapeHtml(empNombre)}</td>
                    <td style="padding:10px 12px; font-size:0.8rem;"><span style="padding:2px 8px; border-radius:6px; background:var(--bg3); font-weight:800;">${escapeHtml(turno)}</span></td>
                    <td style="padding:10px 12px; font-weight:800; color:#2563eb; font-size:0.8rem;">${escapeHtml(customHorario)}</td>
                    <td style="padding:10px 12px; text-align:center;">
                        <button class="btn-premium" style="font-size:0.7rem; padding:4px 8px; margin-right:4px;" onclick="window.loadHorarioCustomEvent('${safeEvId}')" title="Cargar en el formulario para editar">✏️ Editar</button>
                        <button class="btn-premium" style="font-size:0.7rem; padding:4px 8px; background:rgba(239,68,68,0.1); color:#ef4444; border:1px solid rgba(239,68,68,0.3);" onclick="window.deleteHorarioCustomEvent('${safeEvId}')" title="Eliminar este horario personalizado">🗑️ Eliminar</button>
                    </td>
                </tr>
            `;
        }).join('');
    } catch (err) {
        console.error('[RENDER_CUSTOM_HORARIOS_ERROR]', err);
        listBody.innerHTML = '<tr><td colspan="6" style="padding:20px; text-align:center; color:#ef4444; font-size:0.8rem;">Error cargando horarios personalizados: ' + escapeHtml(err.message) + '</td></tr>';
    }
};

window.loadHorarioCustomEvent = async (eventId) => {
    try {
        const eventos = await window.TurnosDB.fetchEventos();
        const ev = (eventos || []).find(e => String(e.id) === String(eventId));
        if (!ev) return;

        window._editingCustomHorarioEventId = ev.id;

        const hotelSel = document.getElementById('horarioModHotel');
        const empSel = document.getElementById('horarioModEmp');
        const fechaInput = document.getElementById('horarioModFecha');
        const turnoSel = document.getElementById('horarioModTurno');
        const horarioInput = document.getElementById('horarioModHorario');

        if (hotelSel && (ev.hotel_origen || ev.hotel_destino || ev.hotel_id)) {
            hotelSel.value = ev.hotel_origen || ev.hotel_destino || ev.hotel_id;
        }
        if (empSel && (ev.empleado_id || ev.payload?.empleado_id)) {
            empSel.value = ev.empleado_id || ev.payload?.empleado_id;
        }
        if (fechaInput && (ev.fecha_inicio || ev.fecha)) {
            fechaInput.value = ev.fecha_inicio || ev.fecha;
        }
        if (turnoSel && (ev.turno_nuevo || ev.payload?.destino)) {
            turnoSel.value = ev.turno_nuevo || ev.payload?.destino;
        }
        if (horarioInput) {
            horarioInput.value = ev.payload?.horario || ev.horario || (ev.observaciones ? ev.observaciones.replace('Horario:', '').trim() : '');
        }

        const status = document.getElementById('horarioDailyStatus');
        if (status) {
            status.style.color = '#3b82f6';
            status.textContent = 'Modificando horario existente. Pulsa "Guardar Horario del Día" para actualizarlo.';
        }
    } catch (e) {
        console.error('[LOAD_CUSTOM_HORARIO_ERROR]', e);
    }
};

window.deleteHorarioCustomEvent = async (eventId) => {
    if (!confirm('¿Estás seguro de que deseas eliminar este horario personalizado?')) return;
    try {
        const { error } = await window.supabase.from('eventos_cuadrante').update({ estado: 'anulado' }).eq('id', eventId);
        if (error) throw error;

        if (window.TurnosDB?.clearCache) window.TurnosDB.clearCache();
        await window.renderHorariosSection();
        if (window.renderPreview) await window.renderPreview();
        alert('Horario personalizado eliminado correctamente.');
    } catch (err) {
        alert('Error eliminando horario: ' + err.message);
    }
};

window.saveHorariosConfig = () => {
    const tp = document.getElementById('cfg-horario-tp')?.value?.trim();
    const m = document.getElementById('cfg-horario-m')?.value?.trim();
    const t = document.getElementById('cfg-horario-t')?.value?.trim();
    const n = document.getElementById('cfg-horario-n')?.value?.trim();

    const config = { p: tp, m, t, n };
    localStorage.setItem('turnos_horarios_config', JSON.stringify(config));

    if (window.TurnosRules?.definitions) {
        if (tp) window.TurnosRules.definitions.p.horario = tp;
        if (m) window.TurnosRules.definitions.m.horario = m;
        if (t) window.TurnosRules.definitions.t.horario = t;
        if (n) window.TurnosRules.definitions.n.horario = n;
    }

    const status = document.getElementById('horariosSaveStatus');
    if (status) {
        status.textContent = '✓ Horarios estándar guardados y aplicados correctamente.';
        setTimeout(() => { status.textContent = ''; }, 4000);
    }
};

window.saveHorarioDailyOverride = async () => {
    const status = document.getElementById('horarioDailyStatus');
    if (status) { status.style.color = 'var(--text-dim)'; status.textContent = 'Guardando...'; }

    const hotel = document.getElementById('horarioModHotel')?.value;
    const empId = document.getElementById('horarioModEmp')?.value;
    const fecha = document.getElementById('horarioModFecha')?.value;
    const turno = document.getElementById('horarioModTurno')?.value;
    const horario = document.getElementById('horarioModHorario')?.value?.trim();

    if (!hotel || !empId || !fecha) {
        if (status) { status.style.color = '#ef4444'; status.textContent = 'Hotel, empleado y fecha son obligatorios.'; }
        return;
    }

    try {
        const record = {
            empleado_id: empId,
            hotel_id: hotel,
            fecha: fecha,
            turno: turno,
            updated_by: 'ADMIN_HORARIO_MODULO'
        };

        const { error } = await window.supabase.from('turnos').upsert([record], { onConflict: 'empleado_id,fecha' });
        if (error) throw error;

        // Buscar evento existente resolviendo identidades con eventoPerteneceAEmpleado
        const existingEvents = await window.TurnosDB.fetchEventos();
        const existing = (existingEvents || []).find(ev => 
            window.normalizeEstado(ev.estado) !== 'anulado' &&
            (window.eventoPerteneceAEmpleado ? window.eventoPerteneceAEmpleado(ev, empId) : String(ev.empleado_id) === String(empId)) &&
            window.normalizeDate(ev.fecha_inicio || ev.fecha) === window.normalizeDate(fecha) &&
            (ev.payload?.horario || (ev.observaciones && ev.observaciones.startsWith('Horario:')))
        );

        const targetEventId = window._editingCustomHorarioEventId || existing?.id;

        if (horario) {
            await window.TurnosDB.upsertEvento({
                ...(targetEventId ? { id: targetEventId } : {}),
                tipo: 'CAMBIO_TURNO',
                empleado_id: empId,
                hotel_origen: hotel,
                hotel_destino: hotel,
                fecha_inicio: fecha,
                fecha_fin: fecha,
                turno_original: turno,
                turno_nuevo: turno,
                estado: 'activo',
                observaciones: `Horario: ${horario}`,
                payload: {
                    origen: turno,
                    destino: turno,
                    horario: horario
                }
            });
        } else if (targetEventId) {
            // Si se guardó vaciando el horario personalizado pero existía un evento previo, anularlo
            await window.supabase.from('eventos_cuadrante').update({ estado: 'anulado' }).eq('id', targetEventId);
        }

        window._editingCustomHorarioEventId = null;

        if (status) {
            status.style.color = '#10b981';
            status.textContent = '✓ Horario del día guardado correctamente para ' + fecha;
            setTimeout(() => { status.textContent = ''; }, 4000);
        }

        if (window.TurnosDB?.clearCache) window.TurnosDB.clearCache();
        await window.renderHorariosSection();
        if (window.renderPreview) await window.renderPreview();
    } catch (err) {
        if (status) { status.style.color = '#ef4444'; status.textContent = 'Error guardando: ' + err.message; }
    }
};

/**
 * Navegación inteligente desde el Dashboard a puntos específicos de conflicto.
 */
window.goToOperationalIssue = (empId, date, type) => {
    console.log(`[NAVEGACIÓN] Dirigiendo a: ${empId}, Fecha: ${date}, Tipo: ${type}`);
    
    if (type === 'PLAZA_PENDIENTE') {
        window.goToPendingPlazasExcel();
    } else if (type === 'SIN_ID_INTERNO') {
        // Problemas de base de datos -> Ir al Excel
        window.goToExcelRecord(empId, date);
    } else if (date) {
        // Problemas operativos puntuales -> Ir a la Vista Previa (Calendario)
        window.goToPreviewRecord(empId, date);
    } else {
        // Problemas de perfil -> Ir a Empleados y abrir ficha
        window.switchSection('employees');
        window.openEmpDrawer(empId);
    }
};

window.goToPendingPlazasExcel = () => {
    const today = new Date();
    const end = new Date(today);
    end.setFullYear(end.getFullYear() + 2);

    window.excelFilters = { search: '', onlyPending: true };
    window._excelPreset = {
        hotel: 'all',
        dateStart: window.isoDate(today),
        dateEnd: window.isoDate(end)
    };
    window.switchSection('excel');
};

window.goToPendingAssignmentsExcel = async () => {
    let items = Array.isArray(window._dashboardPendingAssignments)
        ? window._dashboardPendingAssignments
        : [];
    if (items.length === 0 && window.getCurrentYearPendingAssignments) {
        const pending = await window.getCurrentYearPendingAssignments(new Date().getFullYear());
        items = pending.items || [];
    }
    const todayISO = window.isoDate ? window.isoDate(new Date()) : new Date().toISOString().slice(0, 10);
    const firstItem = items
        .slice()
        .sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')))[0] || {};
    const targetDate = String(firstItem.fecha || todayISO).slice(0, 10);
    const dateStart = window.getWeekStartISO ? window.getWeekStartISO(targetDate) : targetDate;
    const dateEnd = window.addIsoDays ? window.addIsoDays(dateStart, 6) : targetDate;
    const search = firstItem.empleadoId || firstItem.empleado || '';

    window.excelFilters = { search, onlyPending: true };
    window._excelPreset = {
        hotel: firstItem.hotel || 'all',
        dateStart,
        dateEnd,
        search,
        onlyPending: true
    };
    window.switchSection('excel');
};

window.goToExcelRecord = (empId, date) => {
    window.switchSection('excel');
    window.excelFilters = window.excelFilters || {};
    window.excelFilters.search = empId === '¿?' ? '' : empId; // No filtramos por '¿?' para ver el contexto
    if (date) {
        const month = date.slice(0, 7);
        const monthInput = document.getElementById('excelMonth');
        if (monthInput) monthInput.value = month;
    }
    window.renderExcelView();
    
    setTimeout(() => {
        const rows = document.querySelectorAll('.excel-row-hover');
        for (const row of rows) {
            if (row.textContent.includes(empId)) {
                row.scrollIntoView({ behavior: 'smooth', block: 'center' });
                row.style.transition = 'background 0.5s';
                row.style.background = '#fef3c7';
                setTimeout(() => row.style.background = '', 3000);
                break;
            }
        }
    }, 600);
};

window.goToPreviewRecord = (empId, date) => {
    window.switchSection('preview');
    if (date) {
        const monday = window.getWeekStartISO(date);
        const input = document.getElementById('datePicker');
        if (input) {
            input.value = monday;
            // Si flatpickr está activo, actualizarlo
            if (input._flatpickr) input._flatpickr.setDate(monday);
        }
    }
    window.renderPreview();
    
    setTimeout(() => {
        const empRows = document.querySelectorAll('.employee-row-header, .puesto-row-header');
        let found = false;
        for (const row of empRows) {
             if (row.textContent.toLowerCase().includes(empId.toLowerCase())) {
                 row.scrollIntoView({ behavior: 'smooth', block: 'center' });
                 const container = row.closest('.preview-row') || row.parentElement;
                 container.style.transition = 'outline 0.3s';
                 container.style.outline = '4px solid #3b82f6';
                 container.style.outlineOffset = '-4px';
                 container.style.borderRadius = '12px';
                 container.style.zIndex = '10';
                 setTimeout(() => {
                     container.style.outline = 'none';
                 }, 5000);
                 found = true;
                 break;
             }
        }
        if (!found) console.warn(`[NAVEGACIÓN] No se encontró la fila para ${empId} en Vista Previa`);
    }, 1200);
};
// ==========================================
// MÓDULO: MODO EXCEL (RESTAURADO)
// ==========================================
// Resolve support status on the shift date, not retroactively from today's profile.
window.isExcelCoverageSupport = (emp, date) => {
    const norm = window.normalizeId || ((raw) => String(raw || '').trim().toLowerCase());
    const identities = [emp?.id_interno, emp?.id, emp?.empleado_id, emp?.nombre].map(norm);
    if (identities.includes('emp-0006') || identities.includes('natalio')) return false;
    const day = String(date || '').slice(0, 10);
    if (identities.includes('emp-0009') || identities.includes('diana')) {
        return /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= '2027-11-12';
    }
    const type = norm(emp?.tipoPersonal || emp?.tipo_personal || emp?.tipo || '');
    return type === 'apoyo' || type === 'ocasional';
};

window.renderExcelView = async () => {
    try {
    const container = $('#excel-grid-container');
    if (!container) return;

    // Asegurar carga del mapa de orden V9
    await window.loadV9ExcelOrderMap();
    
    const oldHotelSelect = $('#excelHotel');
    const oldDateStart = $('#excelDateStart')?.value;
    const oldDateEnd = $('#excelDateEnd')?.value;
    const preset = window._excelPreset || null;
    if (preset) window._excelPreset = null;
    const selectedHotel = preset?.hotel || oldHotelSelect?.value || 'all';

    container.innerHTML = '<div style="padding: 2rem; text-align: center; color: var(--text-dim);"><i class="fas fa-spinner fa-spin"></i> Cargando Excel base...</div>';
    
        let dateStart = preset?.dateStart || oldDateStart;
        let dateEnd = preset?.dateEnd || oldDateEnd;
        if (!dateStart || !dateEnd) {
            const now = new Date();
            dateStart = window.isoDate(new Date(now.getFullYear(), now.getMonth(), 1));
            dateEnd = window.isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
        }

        const wStartStr = window.getWeekStartISO(dateStart);
        const wEndStr = window.isoDate(new Date(new Date(dateEnd + 'T12:00:00').getTime() + 7 * 86400000));
        
        let [dbHotels, freshEmps] = await Promise.all([
            window.getAvailableHotels(),
            window.TurnosDB?.getEmpleados ? window.TurnosDB.getEmpleados(true) : Promise.resolve([])
        ]);
        if (freshEmps && freshEmps.length > 0) {
            window.empleadosGlobales = freshEmps;
        }
        const rawData = await window.TurnosDB.fetchTurnosBase(wStartStr, wEndStr, selectedHotel === 'all' ? null : selectedHotel);
        
        if (!window.excelFilters) window.excelFilters = { search: '', onlyPending: false };
        if (preset?.search !== undefined) window.excelFilters.search = preset.search || '';
        if (preset?.onlyPending !== undefined) window.excelFilters.onlyPending = Boolean(preset.onlyPending);
        // Helper: valid internal ID
        // También acepta empleado_id vacante (vacante-cumbria-N) como posición planificable sin persona asignada
        const _isVacantePlaceholder = (empId) => String(empId || '').startsWith('vacante-');
        const _hasValidId = (empId) => {
            if (_isVacantePlaceholder(empId)) return true; // posición vacante: válida para el cuadrante
            const profile = (window.empleadosGlobales || []).find(e => window.normalizeId(e.id) === window.normalizeId(empId) || window.normalizeId(e.nombre) === window.normalizeId(empId));
            const idInt = String(profile?.id_interno || '').trim();
            return /^EMP-\d{4,}$/.test(idInt);
        };
        if (window.pendingChangesCount === undefined) window.pendingChangesCount = 0;
        
        const getEmpLabel = (empId) => {
            if (!empId) return 'Desconocido';
            if (_isVacantePlaceholder(empId)) return '⚠️ SIN NOMBRE'; // posición vacante visual
            const profile = (window.empleadosGlobales || []).find(e => window.normalizeId(e.id) === window.normalizeId(empId) || window.normalizeId(e.nombre) === window.normalizeId(empId));
            if (!profile) return `${empId} [${empId}]`;
            const idInt = profile.id_interno || profile.id || empId;
            return `${profile.nombre || empId} [${idInt}]`;
        };
        const TURNO_MAP = { 'M': 'Mañana', 'Mañana': 'Mañana', 'T': 'Tarde', 'Tarde': 'Tarde', 'N': 'Noche', 'Noche': 'Noche', 'D': 'Descanso', 'Descanso': 'Descanso', 'TP': 'T/P', 'T/P': 'T/P', '-': 'Pendiente de asignar', '—': 'Pendiente de asignar', '': 'Pendiente de asignar', null: 'Pendiente de asignar' };
        const excelShiftCoverageCode = (value) => {
            const raw = String(value || '').trim();
            if (!raw || /pendiente|vacaciones|baja|permiso/i.test(raw)) return '';
            const text = raw
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .trim();
            if (text.includes('t/p') || text.includes('partido')) return '';
            if (text === 'm' || text.startsWith('ma')) return 'M';
            if (text === 't' || text.startsWith('tar')) return 'T';
            if (text === 'n' || text.startsWith('noc')) return 'N';
            if (text === 'd' || text.startsWith('desc')) return 'D';
            const normalized = window.normalizePreviewTurno ? window.normalizePreviewTurno(raw) : raw.toUpperCase();
            if (normalized === 'M') return 'M';
            if (normalized === 'T') return 'T';
            if (normalized === 'N') return 'N';
            if (normalized === 'D') return 'D';
            return '';
        };
        const buildExcelCoverageWarnings = (rows) => {
            const byDate = new Map();
            (rows || []).forEach(row => {
                if (!row.hasValidId) return;
                row.values.forEach((value, offset) => {
                    const currDate = new Date(`${row.weekStart}T12:00:00`);
                    currDate.setDate(currDate.getDate() + offset);
                    const date = window.isoDate(currDate);
                    if (!date || date < dateStart || date > dateEnd) return;
                    if (!byDate.has(date)) byDate.set(date, { M: 0, T: 0, N: 0, D: 0, assigned: 0, supportWorking: 0 });
                    const item = byDate.get(date);
                    const mapped = TURNO_MAP[value] || value;
                    if (String(mapped || '').trim() && mapped !== 'Pendiente de asignar') item.assigned++;
                    const code = excelShiftCoverageCode(mapped);
                    if (item[code] !== undefined) item[code]++;
                    if (_isSupport(row.empId, date) && ['M', 'T', 'N'].includes(code)) item.supportWorking++;
                });
            });
            return Array.from(byDate.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([date, counts]) => {
                if (counts.assigned === 0) return null;
                const missing = [];
                if (counts.M < 1) missing.push('mañana');
                if (counts.T < 1) missing.push('tarde');
                if (counts.N < 1) missing.push('noche');
                if (counts.D < 1) missing.push('descanso');
                if (missing.length === 0) return null;
                return { date, counts, missing };
            }).filter(Boolean);
        };
        const renderExcelCoverageWarnings = (warnings) => {
            return `<div class="excel-coverage-alerts" style="${warnings && warnings.length ? 'display:grid;' : 'display:none;'} gap:8px; padding:12px 20px; border-bottom:1px solid #fecaca; background:#fef2f2;">${(warnings || []).map(item => `<div style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:9px 11px; border:1px solid #fecaca; border-radius:12px; background:white; color:#991b1b; font-size:0.78rem; font-weight:800;"><span><i class="fas fa-triangle-exclamation" style="margin-right:8px;"></i>${window.fmtDateLegacy(item.date)}: falta ${item.missing.join(', ')}</span><span style="color:#64748b;">M ${item.counts.M} · T ${item.counts.T} · N ${item.counts.N} · D ${item.counts.D}</span></div>`).join('')}</div>`;
        };
        let totalPendientes = 0;
        let totalSupportPendientes = 0;
        let totalNoId = 0;
        // PHASE 1: Group WITHOUT employee filter — to compute available employees
        const grouped = {};
        const _coverageProfiles = new Map();
        (window.empleadosGlobales || []).forEach(emp => {
            [emp.id, emp.nombre, emp.id_interno].filter(Boolean).forEach(id =>
                _coverageProfiles.set(window.normalizeId(id), emp));
        });
        const _isSupport = (empId, date) => !String(empId || '').startsWith('vacante-') &&
            window.isExcelCoverageSupport(_coverageProfiles.get(window.normalizeId(empId)), date);
        // Pre-compute no-ID set
        const _noIdSet = new Set();

        rawData.forEach(record => {
            const empId = record.empleado_id || 'Desconocido';
            if (empId.startsWith('_DUP') || empId.startsWith('Test_') || empId.startsWith('test_')) return;
            const h = record.hotel_id || 'Sin Hotel';
            if (selectedHotel !== 'all' && h !== selectedHotel) return;
            const wStart = window.getWeekStartISO(record.fecha);
            const val = record.turno || '—';
            const isPending = (val === '—' || val === '-' || !val);
            const isSupport = _isSupport(empId, record.fecha);
            const hasId = _hasValidId(empId);
            if (!hasId) _noIdSet.add(empId);
            // Count pendientes within selected date range
            if (isPending && record.fecha >= dateStart && record.fecha <= dateEnd) {
                if (!hasId) { totalNoId++; }
                else if (isSupport) { totalSupportPendientes++; }
                else { totalPendientes++; }
            }
            if (!grouped[h]) grouped[h] = {};
            if (!grouped[h][wStart]) grouped[h][wStart] = {};
            if (!grouped[h][wStart][empId]) grouped[h][wStart][empId] = { values: Array(7).fill('—'), hasPending: false, hasSupportPending: false, isSupport, hasValidId: hasId };
            const offset = window.getDayOffsetFromWeek(wStart, record.fecha);
            if (offset >= 0 && offset <= 6) {
                grouped[h][wStart][empId].values[offset] = val;
                if (isPending && !isSupport) grouped[h][wStart][empId].hasPending = true;
                if (isPending && isSupport && hasId) grouped[h][wStart][empId].hasSupportPending = true;
            }
        });
        // Apply onlyPending filter to grouped (for available employee computation)
        if (window.excelFilters.onlyPending) {
            Object.keys(grouped).forEach(h => {
                Object.keys(grouped[h]).forEach(w => {
                    Object.keys(grouped[h][w]).forEach(e => { if (!grouped[h][w][e].hasPending) delete grouped[h][w][e]; });
                    if (Object.keys(grouped[h][w]).length === 0) delete grouped[h][w];
                });
                if (Object.keys(grouped[h]).length === 0) delete grouped[h];
            });
        }
        // PHASE 2: Compute available employees from primary-filtered data (within period)
        const _availableExcelEmps = new Set();
        Object.entries(grouped).forEach(([h, hotelData]) => {
            Object.entries(hotelData).forEach(([wStart, weekData]) => {
                // Only count weeks that intersect the user's selected period
                const wEndDate = new Date(wStart + 'T12:00:00');
                wEndDate.setDate(wEndDate.getDate() + 6);
                const wEnd = window.isoDate(wEndDate);
                if (wStart > dateEnd || wEnd < dateStart) return;
                Object.keys(weekData).forEach(empId => _availableExcelEmps.add(empId));
            });
        });
        // Reset selection if employee no longer in filtered set
        if (window.excelFilters.search && !_availableExcelEmps.has(window.excelFilters.search)) {
            window.excelFilters.search = '';
        }
        // PHASE 3: Apply employee filter to grouped for table rendering
        if (window.excelFilters.search) {
            const selEmp = window.excelFilters.search;
            Object.keys(grouped).forEach(h => {
                Object.keys(grouped[h]).forEach(w => {
                    Object.keys(grouped[h][w]).forEach(e => {
                        if (window.normalizeId(e) !== window.normalizeId(selEmp)) delete grouped[h][w][e];
                    });
                    if (Object.keys(grouped[h][w]).length === 0) delete grouped[h][w];
                });
                if (Object.keys(grouped[h]).length === 0) delete grouped[h];
            });
        }
        const hotelsToRender = selectedHotel === 'all' ? dbHotels : [selectedHotel];
        const saveBtnActive = window.pendingChangesCount > 0;
        container.innerHTML = `
            <div class="excel-toolbar">
                <div class="toolbar-group"><label>Hotel</label><select id="excelHotel" class="toolbar-input" onchange="window.renderExcelView()"><option value="all">Ver Todos</option>${dbHotels.map(h => `<option value="${h}" ${h === selectedHotel ? 'selected' : ''}>${h}</option>`).join('')}</select></div>
                <div class="toolbar-group">
                    <label>Periodo</label>
                    <div style="display:flex; align-items:center; gap:4px;">
                        <button type="button" class="btn-nav-week" onclick="window.changeExcelWeek(-1)" title="Semana anterior" style="border:1px solid #cbd5e1; background:#f8fafc; color:#334155; width:32px; height:36px; border-radius:8px; cursor:pointer; font-weight:900; font-size:14px; display:flex; align-items:center; justify-content:center; transition:all 0.15s; box-shadow:0 1px 2px rgba(0,0,0,0.05);" onmouseover="this.style.background='#e2e8f0'; this.style.borderColor='#94a3b8';" onmouseout="this.style.background='#f8fafc'; this.style.borderColor='#cbd5e1';">◀</button>
                        <input type="text" id="excelRangePicker" class="toolbar-input" placeholder="Seleccionar periodo..." readonly style="width:190px; cursor:pointer; text-align:center; font-weight:700;">
                        <button type="button" class="btn-nav-week" onclick="window.changeExcelWeek(1)" title="Semana siguiente" style="border:1px solid #cbd5e1; background:#f8fafc; color:#334155; width:32px; height:36px; border-radius:8px; cursor:pointer; font-weight:900; font-size:14px; display:flex; align-items:center; justify-content:center; transition:all 0.15s; box-shadow:0 1px 2px rgba(0,0,0,0.05);" onmouseover="this.style.background='#e2e8f0'; this.style.borderColor='#94a3b8';" onmouseout="this.style.background='#f8fafc'; this.style.borderColor='#cbd5e1';">▶</button>
                    </div>
                    <input type="hidden" id="excelDateStart" value="${dateStart}">
                    <input type="hidden" id="excelDateEnd" value="${dateEnd}">
                </div>
                <div class="toolbar-group">
                    <label>Empleado / ID</label>
                    <select id="excelSearch" class="toolbar-input" onchange="window.excelFilters.search=this.value; window.renderExcelView()">
                        <option value="">Ver Todos los Empleados</option>
                        ${(() => {
                            // Use pre-computed _availableExcelEmps from Phase 2 (before employee filter)
                            const empProfiles = Array.from(_availableExcelEmps)
                                .map(id => {
                                    const profile = (window.empleadosGlobales || []).find(e => window.normalizeId(e.id) === window.normalizeId(id) || window.normalizeId(e.nombre) === window.normalizeId(id));
                                    return { id, nombre: profile?.nombre || id, id_interno: profile?.id_interno || id, isDup: id.includes('_DUP'), hasValidId: _hasValidId(id) };
                                })
                                .filter(e => !e.isDup && e.hasValidId)
                                .sort((a,b) => (a.nombre || '').localeCompare(b.nombre || ''));
                            if (empProfiles.length === 0) return '<option value="" disabled>Sin empleados para este filtro</option>';
                            return empProfiles.map(e => `<option value="${e.id}" ${window.excelFilters.search === e.id ? 'selected' : ''}>${e.nombre} [${e.id_interno}]</option>`).join('');
                        })()}
                    </select>
                </div>
                <div class="toolbar-group"><label>Filtro Rápido</label><label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-size:0.8rem; text-transform:none; color:#1e293b; font-weight:600;"><input type="checkbox" id="excelOnlyPending" ${window.excelFilters.onlyPending ? 'checked' : ''} onchange="window.excelFilters.onlyPending=this.checked; window.renderExcelView()"> Solo Pendientes</label></div>
                <div class="toolbar-group" style="margin-left:auto; text-align:right;"><label>Pendientes</label><div style="font-weight:900; color:#b91c1c; font-size:1.1rem;"><span id="excelCounter">${totalPendientes}</span></div>${totalSupportPendientes > 0 ? `<div style="font-size:0.7rem; color:#64748b; font-weight:500;">Apoyo: ${totalSupportPendientes}</div>` : ''}${_noIdSet.size > 0 ? `<div style="font-size:0.65rem; color:#ef4444; font-weight:500;">Sin ID: ${_noIdSet.size} emp.</div>` : ''}</div>
                <button class="btn-premium" onclick="window.openRefuerzoModal()" style="padding:10px 18px; font-size:0.75rem; font-weight:700; white-space:nowrap; background:linear-gradient(135deg,#3b82f6,#2563eb); color:white; border:none; border-radius:12px; cursor:pointer;"><i class="fas fa-user-plus"></i> Añadir refuerzo</button>
                <button id="btnGuardarBase" class="btn-save-base ${saveBtnActive ? 'active' : ''}" ${!saveBtnActive ? 'disabled' : ''} onclick="window.saveTurnosBaseDirect()" title="${!saveBtnActive ? 'No hay cambios pendientes' : 'Guardar todos los cambios realizados'}"><i class="fas fa-save"></i> ${saveBtnActive ? `Guardar cambios (${window.pendingChangesCount})` : 'Guardar base'}</button>
            </div>
        `;
        const sections = hotelsToRender.map(hotel => {
            const hotelData = grouped[hotel];
            if (!hotelData) return '';
            const rows = [];
            Object.keys(hotelData).sort().forEach(wStart => {
                // Filter: only show weeks that intersect the user's selected period
                const wEndDate = new Date(wStart + 'T12:00:00');
                wEndDate.setDate(wEndDate.getDate() + 6);
                const wEnd = window.isoDate(wEndDate);
                if (wStart > dateEnd || wEnd < dateStart) return; // no intersection
                Object.keys(hotelData[wStart]).sort((a, b) => {
                    const orderA = window.getV9ExcelOrder(hotel, wStart, a) || 999999;
                    const orderB = window.getV9ExcelOrder(hotel, wStart, b) || 999999;
                    if (orderA !== orderB) return orderA - orderB;
                    return a.localeCompare(b);
                }).forEach(emp => {
                    const entry = hotelData[wStart][emp];
                    // Exclude employees without valid ID from operational view
                    if (!entry.hasValidId) return;
                    rows.push({ weekStart: wStart, empId: emp, displayName: getEmpLabel(emp), values: entry.values, hotel: hotel, isSupport: entry.isSupport, hasValidId: entry.hasValidId });
                });
            });
            if (rows.length === 0) return '';
            const coverageWarnings = buildExcelCoverageWarnings(rows);
            return `
                <div class="excel-hotel-section" data-hotel="${escapeHtml(hotel)}" style="background:white; border:1px solid #e2e8f0; border-radius:16px; overflow:hidden; margin-bottom:24px; box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
                    <div style="padding:16px 20px; font-weight:800; color:#1e293b; background:#f8fafc; border-bottom:1px solid #e2e8f0; display:flex; justify-content:space-between;"><span>${hotel}</span><span style="font-size:0.7rem; color:#64748b; font-weight:600;">MOSTRANDO ${rows.length} FILAS</span></div>
                    ${renderExcelCoverageWarnings(coverageWarnings)}
                    ${[...new Set(rows.map(row => row.weekStart))].map(weekStart => `<div style="overflow:auto;"><table style="width:100%; border-collapse:collapse; min-width:980px;"><thead><tr style="background:#f8fafc;"><th style="padding:12px; border-bottom:1px solid #e2e8f0; text-align:left; font-size:0.7rem; color:#64748b; text-transform:uppercase;">Semana</th><th style="padding:12px; border-bottom:1px solid #e2e8f0; text-align:left; font-size:0.7rem; color:#64748b; text-transform:uppercase;">Empleado</th>${['LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB', 'DOM'].map((day, offset) => { const date = new Date(weekStart + 'T12:00:00'); date.setDate(date.getDate() + offset); return `<th style="padding:12px 8px; border-bottom:1px solid #e2e8f0; text-align:center; font-size:0.7rem; color:#64748b;">${day}<span class="excel-header-date">${window.formatExcelDate(window.isoDate(date))}</span></th>`; }).join('')}</tr></thead><tbody>${rows.filter(row => row.weekStart === weekStart).map(row => `
                                    <tr class="excel-row-hover"><td style="padding:12px; border-bottom:1px solid #f1f5f9; white-space:nowrap; color:#64748b; font-size:0.8rem;">${window.formatExcelDate(row.weekStart)}</td><td style="padding:12px; border-bottom:1px solid #f1f5f9; min-width:220px; font-weight:600; color:#334155; font-size:0.85rem;">${String(row.empId).startsWith('vacante-') ? `<button type="button" class="btn-premium" data-vacancy="${escapeHtml(row.empId)}" data-hotel="${escapeHtml(row.hotel)}" data-week="${row.weekStart}" onclick="window.openWeeklyVacancy(this)" style="font-size:0.8rem;">${row.displayName} · Asignar sustituto</button>` : row.displayName}</td>${[0, 1, 2, 3, 4, 5, 6].map(offset => {
                                            const dbVal = row.values[offset];
                                            const mappedVal = TURNO_MAP[dbVal] || dbVal;
                                            const isPendiente = (mappedVal === 'Pendiente de asignar');
                                            const options = ['Pendiente de asignar', 'Mañana', 'Tarde', 'T/P', 'Noche', 'Descanso'].map(o => `<option value="${o}" ${o === mappedVal ? 'selected' : ''}>${o}</option>`).join('');
                                            const currDate = new Date(row.weekStart); currDate.setDate(currDate.getDate() + offset);
                                            const dStr = window.isoDate(currDate);
                                            const isSupport = _isSupport(row.empId, dStr);
                                            const pendClass = isPendiente ? 'turno-pendiente-alerta' : '';
                                            const isDescanso = (mappedVal === 'Descanso');
                                            const isSpecialRest = isDescanso && (window.TurnosRules?.isSpecialRestDate ? window.TurnosRules.isSpecialRestDate(dStr) : /(?:12-24|12-25|12-31|01-01)$/.test(dStr));
                                            const descansoClass = isDescanso ? (isSpecialRest ? 'turno-descanso-especial' : 'turno-descanso-verde') : '';
                                            return `<td style="padding:6px; border-bottom:1px solid #f1f5f9; text-align:center;"><select aria-label="Turno del ${window.formatExcelDate(dStr)}" class="turno-edit-select ${pendClass} ${descansoClass}" data-hotel="${row.hotel}" data-emp="${row.empId}" data-date="${dStr}" data-original="${dbVal}" data-support="${isSupport ? '1' : '0'}" data-valid-id="${row.hasValidId ? '1' : '0'}" style="width:110px; padding:6px; border:1px solid #e2e8f0; border-radius:8px; background:#f8fafc; text-align:center; color:#475569; font-size:0.8rem; cursor:pointer;" onchange="window.handleExcelCellChange(this)">${options}</select></td>`;
                                        }).join('')}</tr>`).join('')}</tbody></table></div>`).join('')}</div>`;
        }).join('');
        container.innerHTML += sections || '<div style="padding: 3rem; text-align: center; color: #94a3b8; font-weight:600;">No hay registros que coincidan con los filtros.</div>';
        window.refreshExcelRest12hAlerts?.();

        if (preset?.search) {
            setTimeout(() => {
                const needle = String(preset.search || '').toLowerCase();
                const row = Array.from(container.querySelectorAll('.excel-row-hover'))
                    .find(tr => tr.textContent.toLowerCase().includes(needle));
                if (row) {
                    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    row.style.transition = 'background 0.4s';
                    row.style.background = '#fef3c7';
                    setTimeout(() => { row.style.background = ''; }, 2600);
                }
            }, 150);
        }

        // Inicializar Flatpickr para el rango Excel
        flatpickr("#excelRangePicker", {
            mode: "range",
            dateFormat: "Y-m-d",
            altInput: true,
            altFormat: "d/m/y",
            locale: "es",
            defaultDate: [dateStart, dateEnd],
            onClose: (selectedDates) => {
                if (selectedDates.length === 2) {
                    $('#excelDateStart').value = window.isoDate(selectedDates[0]);
                    $('#excelDateEnd').value = window.isoDate(selectedDates[1]);
                    window.renderExcelView();
                }
            }
        });
    } catch (error) { container.innerHTML = `<div style="padding:2rem; color:red; font-weight:800;">Error cargando Modo Excel: ${error.message}</div>`; }
};

window.refreshExcelCoverageAlarms = () => {
    const shiftCode = (value) => {
        const raw = String(value || '').trim();
        if (!raw || /pendiente|vacaciones|baja|permiso/i.test(raw)) return '';
        const text = raw
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim();
        if (text.includes('t/p') || text.includes('partido')) return '';
        if (text === 'm' || text.startsWith('ma')) return 'M';
        if (text === 't' || text.startsWith('tar')) return 'T';
        if (text === 'n' || text.startsWith('noc')) return 'N';
        if (text === 'd' || text.startsWith('desc')) return 'D';
        const normalized = window.normalizePreviewTurno ? window.normalizePreviewTurno(raw) : raw.toUpperCase();
        if (normalized === 'M') return 'M';
        if (normalized === 'T') return 'T';
        if (normalized === 'N') return 'N';
        if (normalized === 'D') return 'D';
        return '';
    };
    document.querySelectorAll('.excel-hotel-section').forEach(section => {
        const byDate = new Map();
        section.querySelectorAll('select.turno-edit-select').forEach(sel => {
            if (sel.dataset.validId !== '1') return;
            const date = sel.dataset.date;
            if (!date) return;
            if (!byDate.has(date)) byDate.set(date, { M: 0, T: 0, N: 0, D: 0, assigned: 0, supportWorking: 0 });
            const item = byDate.get(date);
            const value = sel.value || '';
            if (value && value !== 'Pendiente de asignar') item.assigned++;
            const code = shiftCode(value);
            if (item[code] !== undefined) item[code]++;
            if (sel.dataset.support === '1' && ['M', 'T', 'N'].includes(code)) item.supportWorking++;
        });
        const warnings = Array.from(byDate.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([date, counts]) => {
            if (counts.assigned === 0) return null;
            const missing = [];
            if (counts.M < 1) missing.push('mañana');
            if (counts.T < 1) missing.push('tarde');
            if (counts.N < 1) missing.push('noche');
            if (counts.D < 1) missing.push('descanso');
            return missing.length ? { date, counts, missing } : null;
        }).filter(Boolean);
        const box = section.querySelector('.excel-coverage-alerts');
        if (!box) return;
        box.style.display = warnings.length ? 'grid' : 'none';
        box.innerHTML = warnings.map(item => `<div style="display:flex; align-items:center; justify-content:space-between; gap:12px; padding:9px 11px; border:1px solid #fecaca; border-radius:12px; background:white; color:#991b1b; font-size:0.78rem; font-weight:800;"><span><i class="fas fa-triangle-exclamation" style="margin-right:8px;"></i>${window.fmtDateLegacy(item.date)}: falta ${item.missing.join(', ')}</span><span style="color:#64748b;">M ${item.counts.M} · T ${item.counts.T} · N ${item.counts.N} · D ${item.counts.D}</span></div>`).join('');
    });
};

window.refreshExcelRest12hAlerts = () => {
    const getShiftWindow = (val) => {
        const s = String(val || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (!s || s === 'descanso' || s === 'd' || s.includes('pendiente') || s === '-' || s === '—') return null;
        if (s === 't/p' || s === 'tp' || s.includes('partido')) return { start: 10, end: 22 };
        if (s === 'm' || s.startsWith('manana')) return { start: 7, end: 15 };
        if (s === 't' || s.startsWith('tarde')) return { start: 15, end: 23 };
        if (s === 'n' || s.startsWith('noche')) return { start: 23, end: 31 };
        return null;
    };

    const byEmp = new Map();
    document.querySelectorAll('select.turno-edit-select').forEach(sel => {
        sel.classList.remove('turno-12h-alerta');
        if (sel.dataset.rest12hWarn === '1') {
            sel.removeAttribute('title');
            delete sel.dataset.rest12hWarn;
        }
        const emp = sel.dataset.emp;
        const date = sel.dataset.date;
        if (!emp || !date) return;
        if (!byEmp.has(emp)) byEmp.set(emp, []);
        byEmp.get(emp).push(sel);
    });

    byEmp.forEach(sels => {
        sels.sort((a, b) => a.dataset.date.localeCompare(b.dataset.date));
        for (let i = 1; i < sels.length; i++) {
            const prev = sels[i - 1];
            const curr = sels[i];
            const t1 = Date.parse(`${prev.dataset.date}T12:00:00Z`);
            const t2 = Date.parse(`${curr.dataset.date}T12:00:00Z`);
            const diffDays = Math.round((t2 - t1) / 86400000);
            if (diffDays !== 1) continue;

            const w1 = getShiftWindow(prev.value);
            const w2 = getShiftWindow(curr.value);
            if (!w1 || !w2) continue;

            const restHours = (24 + w2.start) - w1.end;
            if (restHours < 12) {
                const msg = `⚠️ Descanso menor a 12h entre turnos (${prev.value} → ${curr.value}: ${restHours}h)`;
                prev.classList.add('turno-12h-alerta');
                curr.classList.add('turno-12h-alerta');
                prev.title = msg;
                curr.title = msg;
                prev.dataset.rest12hWarn = '1';
                curr.dataset.rest12hWarn = '1';
            }
        }
    });
};

window.handleExcelCellChange = (sel) => {
    const isPendiente = sel.value === 'Pendiente de asignar';
    const isDescanso = sel.value === 'Descanso';
    const dStr = sel.dataset.date || '';
    const isSpecialRest = isDescanso && (window.TurnosRules?.isSpecialRestDate ? window.TurnosRules.isSpecialRestDate(dStr) : /(?:12-24|12-25|12-31|01-01)$/.test(dStr));
    sel.classList.remove('turno-pendiente-soft');
    sel.classList.toggle('turno-pendiente-alerta', isPendiente);
    sel.classList.toggle('turno-descanso-verde', isDescanso && !isSpecialRest);
    sel.classList.toggle('turno-descanso-especial', isDescanso && isSpecialRest);
    const selects = document.querySelectorAll('.turno-edit-select');
    let changes = 0;
    const REVERSE_MAP = { 'Mañana': 'M', 'Tarde': 'T', 'T/P': 'TP', 'Noche': 'N', 'Descanso': 'D', 'Pendiente de asignar': '—' };
    selects.forEach(s => {
        const currentDb = REVERSE_MAP[s.value] || s.value;
        if (s.dataset.original !== currentDb) changes++;
    });
    window.pendingChangesCount = changes;
    const btn = document.getElementById('btnGuardarBase');
    if (btn) {
        btn.disabled = changes === 0;
        btn.classList.toggle('active', changes > 0);
        btn.innerHTML = `<i class="fas fa-save"></i> ${changes > 0 ? `Guardar cambios (${changes})` : 'Guardar base'}`;
    }
    window.refreshExcelCoverageAlarms?.();
    window.refreshExcelRest12hAlerts?.();
};

window.saveTurnosBaseDirect = async () => {
    const btn = document.getElementById('btnGuardarBase');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Guardando...'; }
    try {
        const selects = document.querySelectorAll('select.turno-edit-select');
        const updates = [];
        const blocked = [];
        const REVERSE_MAP = { 'Mañana': 'M', 'Tarde': 'T', 'T/P': 'TP', 'Noche': 'N', 'Descanso': 'D', 'Pendiente de asignar': '—' };
        selects.forEach(sel => {
            const original = sel.dataset.original;
            const currentDb = REVERSE_MAP[sel.value] || sel.value;
            if (original !== currentDb) {
                const empId = sel.dataset.emp;
                // Validate: employee must have valid internal ID
                const profile = (window.empleadosGlobales || []).find(e => window.normalizeId(e.id) === window.normalizeId(empId) || window.normalizeId(e.nombre) === window.normalizeId(empId));
                const idInt = String(profile?.id_interno || '').trim();
                if (!/^EMP-\d{4,}$/.test(idInt)) {
                    blocked.push(profile?.nombre || empId);
                    return;
                }
                updates.push({ hotel_id: sel.dataset.hotel, empleado_id: empId, fecha: sel.dataset.date, turno: currentDb, updated_by: 'ADMIN_EXCEL_VIEW' });
            }
        });
        if (blocked.length > 0) {
            alert(`⚠️  No se pueden guardar turnos para empleados sin ID interno válido:\n${blocked.join(', ')}`);
        }
        if (updates.length === 0) {
            alert('No hay cambios que guardar.');
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-save"></i> Guardar base'; }
            return;
        }
        const { error } = await window.supabase.from('turnos').upsert(updates, { onConflict: 'empleado_id,fecha' });
        if (error) throw error;
        if (window.localforage) await window.localforage.clear();
        if (window.invalidatePreviewSnapshotCache) window.invalidatePreviewSnapshotCache('excel_base_direct_saved');
        window.__lastGlobalStatus = null;
        window.pendingChangesCount = 0;
        alert('✅ Cambios base guardados correctamente.');
        await window.renderExcelView();
    } catch (err) {
        console.error(err);
        alert('❌ Error al guardar: ' + err.message);
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-save"></i> Guardar cambios'; }
    }
};

// ==========================================
// MÓDULO: AÑADIR REFUERZO (MODAL OPERATIVO)
// ==========================================
window.openRefuerzoModal = async () => {
    const m = document.getElementById('modalRefuerzo');
    if (!m) return;
    const status = document.getElementById('refuerzoStatus');
    const warn = document.getElementById('refuerzoWarning');
    if (status) status.innerHTML = '';
    if (warn) { warn.style.display = 'none'; warn.textContent = ''; }

    const [hotels, emps] = await Promise.all([window.getAvailableHotels(), window.TurnosDB.getEmpleados()]);
    const selectedHotel = document.getElementById('excelHotel')?.value || 'all';

    // Hotel select — pre-select current Excel filter
    const rfHotel = document.getElementById('rfHotel');
    if (rfHotel) {
        rfHotel.innerHTML = hotels.map(h => `<option value="${h}"${h === selectedHotel && selectedHotel !== 'all' ? ' selected' : ''}>${h}</option>`).join('');
    }

    // Employee select — allow ANY active employee, plus external/support option
    const rfEmp = document.getElementById('rfEmp');
    if (rfEmp) {
        const availableEmps = (emps || [])
            .filter(e => e && e.activo !== false)
            .sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));

        let opts = '<option value="" disabled selected>Seleccionar empleado...</option>';
        opts += '<option value="__NEW_APOYO__" style="font-weight:700; color:#2563eb;">➕ Personal de apoyo / extra (no en plantilla)...</option>';
        if (availableEmps.length > 0) {
            opts += '<optgroup label="Plantilla actual">';
            opts += availableEmps.map(e => {
                const tipoNorm = String(e.tipo_personal || e.tipo || '').toLowerCase();
                const tipoTag = tipoNorm === 'apoyo' ? ' (Apoyo)' : '';
                return `<option value="${e.id}">${e.nombre || e.id} [${e.id_interno || e.id}]${tipoTag}</option>`;
            }).join('');
            opts += '</optgroup>';
        }
        rfEmp.innerHTML = opts;
    }

    // Reset manual employee input
    const rfEmpManualWrap = document.getElementById('rfEmpManualWrap');
    const rfEmpManual = document.getElementById('rfEmpManual');
    if (rfEmpManualWrap) rfEmpManualWrap.style.display = 'none';
    if (rfEmpManual) rfEmpManual.value = '';

    // Default date from Excel period
    const ds = document.getElementById('excelDateStart')?.value || '';
    const rfDateStart = document.getElementById('rfDateStart');
    if (rfDateStart) rfDateStart.value = ds;

    // Reset state
    document.getElementById('rfDateEnd').value = '';
    const rfTurno = document.getElementById('rfTurno');
    if (rfTurno) rfTurno.value = '—';
    const rfHorario = document.getElementById('rfHorario');
    if (rfHorario) rfHorario.value = '';
    document.getElementById('rfObs').value = '';
    document.querySelectorAll('input[name="rfTipo"]').forEach(r => { r.checked = (r.value === 'dia'); });
    window.updateRefuerzoFechas();

    m.style.display = 'flex';
    setTimeout(() => m.classList.add('open'), 10);
};

window.closeRefuerzoModal = () => {
    const m = document.getElementById('modalRefuerzo');
    if (m) {
        m.classList.remove('open');
        m.style.display = 'none';
    }
};

window.onRefuerzoEmployeeChange = () => {
    const rfEmp = document.getElementById('rfEmp');
    const wrap = document.getElementById('rfEmpManualWrap');
    const input = document.getElementById('rfEmpManual');
    if (!rfEmp || !wrap) return;

    if (rfEmp.value === '__NEW_APOYO__') {
        wrap.style.display = 'block';
        if (input) setTimeout(() => input.focus(), 50);
    } else {
        wrap.style.display = 'none';
        if (input) input.value = '';
    }
};

window.updateRefuerzoFechas = () => {
    const tipo = document.querySelector('input[name="rfTipo"]:checked')?.value || 'dia';
    const g1 = document.getElementById('rfFechaGroup1');
    const g2 = document.getElementById('rfFechaGroup2');
    const label1 = g1?.querySelector('label');
    if (tipo === 'dia') {
        if (label1) label1.textContent = 'FECHA';
        if (g2) g2.style.display = 'none';
    } else if (tipo === 'semana') {
        if (label1) label1.textContent = 'INICIO DE SEMANA (LUNES)';
        if (g2) g2.style.display = 'none';
    } else {
        if (label1) label1.textContent = 'FECHA INICIO';
        if (g2) g2.style.display = '';
    }
};

window.saveRefuerzo = async () => {
    const status = document.getElementById('refuerzoStatus');
    const warn = document.getElementById('refuerzoWarning');
    const btn = document.getElementById('btnSaveRefuerzo');
    if (status) status.innerHTML = '';
    if (warn) { warn.style.display = 'none'; warn.textContent = ''; }

    const hotel = document.getElementById('rfHotel')?.value;
    let empId = document.getElementById('rfEmp')?.value;
    const tipo = document.querySelector('input[name="rfTipo"]:checked')?.value || 'dia';
    const turno = document.getElementById('rfTurno')?.value || '—';
    const horario = document.getElementById('rfHorario')?.value?.trim() || '';
    const obs = document.getElementById('rfObs')?.value?.trim() || '';
    const dateStart = document.getElementById('rfDateStart')?.value;
    const dateEnd = document.getElementById('rfDateEnd')?.value;

    // Validations
    if (!hotel) { if (status) status.innerHTML = '<span style="color:var(--danger); font-weight:700;">Hotel obligatorio.</span>'; return; }
    if (!empId) { if (status) status.innerHTML = '<span style="color:var(--danger); font-weight:700;">Empleado obligatorio.</span>'; return; }
    if (!dateStart) { if (status) status.innerHTML = '<span style="color:var(--danger); font-weight:700;">Fecha obligatoria.</span>'; return; }

    try {
        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Procesando...';
        }

        let emp = null;
        if (empId === '__NEW_APOYO__') {
            const manualName = document.getElementById('rfEmpManual')?.value?.trim();
            if (!manualName) {
                if (status) status.innerHTML = '<span style="color:var(--danger); font-weight:700;">Debes escribir el nombre del empleado de apoyo.</span>';
                if (btn) { btn.disabled = false; btn.textContent = 'Añadir refuerzo'; }
                return;
            }

            btn.textContent = 'Verificando personal...';

            const allEmps = window.empleadosGlobales || await (window.TurnosDB?.getEmpleados ? window.TurnosDB.getEmpleados(true) : Promise.resolve([])).catch(() => []);
            emp = (allEmps || []).find(e => 
                (e.nombre && window.normalizeId(e.nombre) === window.normalizeId(manualName)) || 
                (e.id && window.normalizeId(e.id) === window.normalizeId(manualName)) ||
                (e.id_interno && window.normalizeId(e.id_interno) === window.normalizeId(manualName))
            );

            if (!emp) {
                btn.textContent = 'Registrando apoyo...';
                const nextId = window.nextEmployeeInternalId ? window.nextEmployeeInternalId() : 'EMP-0001';
                const newEmpPayload = {
                    id: nextId,
                    id_interno: nextId,
                    nombre: manualName,
                    hotel_id: hotel,
                    tipo_personal: 'apoyo',
                    estado_empresa: 'activo',
                    activo: true,
                    orden: 999
                };
                const { error: insErr } = await window.supabase.from('empleados').upsert(newEmpPayload, { onConflict: 'id' });
                if (insErr) {
                    console.warn('[REFUERZO] Direct insert warning:', insErr);
                    if (window.TurnosDB?.upsertEmpleado) {
                        await window.TurnosDB.upsertEmpleado(newEmpPayload).catch(() => {});
                    }
                }
                if (window.TurnosDB?.getEmpleados) {
                    window.empleadosGlobales = await window.TurnosDB.getEmpleados(true);
                }
                emp = (window.empleadosGlobales || []).find(e => e.id === nextId) || newEmpPayload;
            }
            empId = emp.id || emp.id_interno;
        } else {
            emp = (window.empleadosGlobales || await (window.TurnosDB?.getEmpleados ? window.TurnosDB.getEmpleados() : Promise.resolve([]))).find(e => e.id === empId || e.id_interno === empId);
            if (!emp) {
                if (status) status.innerHTML = '<span style="color:var(--danger); font-weight:700;">Empleado no encontrado.</span>';
                if (btn) { btn.disabled = false; btn.textContent = 'Añadir refuerzo'; }
                return;
            }
        }

        // Compute date range
        const dates = [];
        if (tipo === 'dia') {
            dates.push(dateStart);
        } else if (tipo === 'semana') {
            const base = new Date(dateStart + 'T12:00:00');
            const dow = base.getDay();
            const mondayOffset = dow === 0 ? -6 : 1 - dow;
            const monday = new Date(base);
            monday.setDate(monday.getDate() + mondayOffset);
            for (let i = 0; i < 7; i++) {
                const d = new Date(monday);
                d.setDate(d.getDate() + i);
                dates.push(window.isoDate ? window.isoDate(d) : d.toISOString().slice(0, 10));
            }
        } else {
            // Rango
            if (!dateEnd) {
                if (status) status.innerHTML = '<span style="color:var(--danger); font-weight:700;">Fecha fin obligatoria para rango.</span>';
                if (btn) { btn.disabled = false; btn.textContent = 'Añadir refuerzo'; }
                return;
            }
            if (dateEnd < dateStart) {
                if (status) status.innerHTML = '<span style="color:var(--danger); font-weight:700;">Fecha fin no puede ser anterior a inicio.</span>';
                if (btn) { btn.disabled = false; btn.textContent = 'Añadir refuerzo'; }
                return;
            }
            const cur = new Date(dateStart + 'T12:00:00');
            const end = new Date(dateEnd + 'T12:00:00');
            while (cur <= end) {
                dates.push(window.isoDate ? window.isoDate(cur) : cur.toISOString().slice(0, 10));
                cur.setDate(cur.getDate() + 1);
            }
            if (dates.length > 31) {
                if (status) status.innerHTML = '<span style="color:var(--danger); font-weight:700;">Rango máximo: 31 días.</span>';
                if (btn) { btn.disabled = false; btn.textContent = 'Añadir refuerzo'; }
                return;
            }
        }

        btn.textContent = 'Comprobando...';

        // Check for conflicts: employee has M/T/N in another hotel same day
        const existingAll = await window.TurnosDB.fetchTurnosBase(dates[0], dates[dates.length - 1], null);
        const conflicts = [];
        const duplicates = [];
        dates.forEach(d => {
            const existing = existingAll.filter(r => (r.empleado_id === empId || r.empleado_id === emp?.id_interno) && r.fecha === d);
            existing.forEach(r => {
                if (r.hotel_id === hotel) {
                    duplicates.push({ date: d, turno: r.turno });
                } else {
                    const t = (r.turno || '').toUpperCase();
                    if (['M', 'T', 'N', 'MAÑANA', 'TARDE', 'NOCHE'].includes(t)) {
                        conflicts.push({ date: d, hotel: r.hotel_id, turno: r.turno });
                    }
                }
            });
        });

        // Block on conflicts
        if (conflicts.length > 0) {
            const cList = conflicts.map(c => `  ${c.date}: ${c.turno} en ${c.hotel}`).join('\n');
            if (status) status.innerHTML = `<span style="color:var(--danger); font-weight:700;">Conflicto de ubicación:<br><pre style="font-size:0.7rem; margin-top:4px;">${cList}</pre></span>`;
            if (btn) { btn.disabled = false; btn.textContent = 'Añadir refuerzo'; }
            return;
        }

        // Warn on duplicates
        if (duplicates.length > 0) {
            const dList = duplicates.map(d => `  ${d.date}: ${d.turno}`).join('\n');
            if (!confirm(`Ya existen turnos para ${emp?.nombre || empId} en ${hotel}:\n${dList}\n\n¿Quieres reemplazarlos?`)) {
                if (btn) { btn.disabled = false; btn.textContent = 'Añadir refuerzo'; }
                return;
            }
        }

        // Build upsert records
        btn.textContent = 'Guardando turnos...';
        const records = dates.map(d => ({
            empleado_id: empId,
            hotel_id: hotel,
            fecha: d,
            turno: turno,
            updated_by: 'ADMIN_REFUERZO'
        }));

        const { error } = await window.supabase.from('turnos').upsert(records, { onConflict: 'empleado_id,fecha' });
        if (error) throw error;

        if (horario || obs) {
            for (const d of dates) {
                await window.TurnosDB.upsertEvento({
                    tipo: 'CAMBIO_TURNO',
                    empleado_id: empId,
                    hotel_origen: hotel,
                    hotel_destino: hotel,
                    fecha_inicio: d,
                    fecha_fin: d,
                    turno_nuevo: turno,
                    estado: 'activo',
                    observaciones: [horario ? `Horario: ${horario}` : '', obs].filter(Boolean).join(' | '),
                    payload: {
                        destino: turno,
                        horario: horario,
                        observaciones: obs
                    }
                }).catch(e => console.warn('[REFUERZO] Evento warning:', e));
            }
        }

        if (window.addLog) window.addLog(`Refuerzo añadido: ${emp?.nombre || empId} en ${hotel} (${dates.length} día${dates.length !== 1 ? 's' : ''})`, 'info');

        // Cerrar modal de forma directa e inmediata
        window.closeRefuerzoModal();

        // Actualizar vista Excel asegurando lista fresca de empleados
        if (window.renderExcelView) {
            await window.renderExcelView();
        }

    } catch (err) {
        console.error('[REFUERZO] Error:', err);
        if (status) status.innerHTML = `<span style="color:var(--danger); font-weight:700;">Error: ${err.message || err}</span>`;
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Añadir refuerzo';
        }
    }
};

// ==========================================
// MÓDULO: CAMBIOS DE TURNO (DASHBOARD OPERATIVO)
// ==========================================
window.initChangesControls = () => {
    const rangeInput = document.getElementById('chRange');
    if (!rangeInput) return;

    const today = window.isoDate(new Date());
    const next365 = window.isoDate(new Date(Date.now() + 365 * 86400000));

    if (!rangeInput.value) rangeInput.value = `${today} a ${next365}`;

    if (window.flatpickr && !rangeInput._flatpickr) {
        window._changesRangePicker = window.flatpickr(rangeInput, {
            mode: 'range',
            dateFormat: 'Y-m-d',
            locale: 'es',
            defaultDate: [today, next365],
            onClose: (selectedDates, dateStr) => {
                if (selectedDates.length === 2) {
                    rangeInput.value = dateStr;
                    window.renderChanges?.();
                }
            }
        });
    }

    if (!rangeInput.dataset.changeBound) {
        rangeInput.addEventListener('change', () => window.renderChanges?.());
        rangeInput.dataset.changeBound = '1';
    }
};

window.renderChanges = async () => {
    try {
        const tableBody = $('#changes-body');
        const upcomingList = $('#upcoming-changes-list');
        if (!tableBody) return;
        window.initChangesControls?.();

        let [allEventsIncludingAnulados, hotels, requests] = await Promise.all([
            window.TurnosDB.fetchEventos(null, null, true),
            window.TurnosDB.getHotels(),
            window.TurnosDB.fetchPeticiones ? window.TurnosDB.fetchPeticiones() : Promise.resolve([])
        ]);
        const isEventoAnulado = (ev) => String(ev?.estado || '').toLowerCase() === 'anulado';
        let events = (allEventsIncludingAnulados || []).filter(ev => !isEventoAnulado(ev));

        const normalizeChangeKey = (item) => [
            item.fecha_inicio || item.fecha || '',
            item.hotel_origen || item.hotel || '',
            item.empleado_id || item.solicitante || '',
            item.empleado_destino_id || item.companero || '',
            item.turno_nuevo || item.destino || ''
        ].map(v => String(v || '').trim().toLowerCase()).join('|');

        // Una peticion aprobada solo se sincroniza si NUNCA genero eventos. Si sus eventos
        // existen pero estan anulados, la anulacion fue intencionada y no debe resucitarse
        // (antes se recreaban al abrir este panel y alteraban la vista previa).
        const eventPetitionIds = new Set((allEventsIncludingAnulados || []).map(ev => ev.payload?.peticion_id).filter(Boolean));
        const eventKeys = new Set((allEventsIncludingAnulados || [])
            .filter(ev => ['CAMBIO_TURNO', 'INTERCAMBIO_TURNO', 'INTERCAMBIO_HOTEL'].includes(ev.tipo))
            .map(ev => normalizeChangeKey(ev)));

        const pendingSyncMap = new Map();
        (requests || [])
            .filter(req => req.estado === 'aprobada' && !eventPetitionIds.has(req.id))
            .forEach(req => {
                (Array.isArray(req.fechas) ? req.fechas : []).forEach(f => {
                    const fecha = window.TurnosDB.normalizeDate ? window.TurnosDB.normalizeDate(f.fecha) : f.fecha;
                    const key = normalizeChangeKey({
                        fecha_inicio: fecha,
                        hotel_origen: req.hotel,
                        empleado_id: req.solicitante,
                        empleado_destino_id: req.companero,
                        turno_nuevo: f.destino
                    });
                    if (eventKeys.has(key)) return;
                    const current = pendingSyncMap.get(key);
                    const hasRealOrigin = f.origen && !/^[\s\u2014-]+$/.test(String(f.origen));
                    const currentOrigin = current?.fecha?.origen;
                    const currentHasRealOrigin = currentOrigin && !/^[\s\u2014-]+$/.test(String(currentOrigin));
                    if (!current || (hasRealOrigin && !currentHasRealOrigin)) pendingSyncMap.set(key, { req, fecha: f });
                });
            });

        if (pendingSyncMap.size && !window._syncingApprovedChangeRequests) {
            window._syncingApprovedChangeRequests = true;
            try {
                for (const item of pendingSyncMap.values()) {
                    await window.TurnosDB.actualizarEstadoPeticion(item.req.id, 'aprobada');
                }
                allEventsIncludingAnulados = await window.TurnosDB.fetchEventos(null, null, true);
                events = (allEventsIncludingAnulados || []).filter(ev => !isEventoAnulado(ev));
                requests = window.TurnosDB.fetchPeticiones ? await window.TurnosDB.fetchPeticiones() : requests;
            } finally {
                window._syncingApprovedChangeRequests = false;
            }
        }

        const changeSource = events || [];
        const hotelSel = $('#chHotel');
        if (hotelSel && hotelSel.options.length <= 1) {
            hotels.forEach(h => {
                const opt = document.createElement('option');
                opt.value = h; opt.textContent = h;
                hotelSel.appendChild(opt);
            });
        }

        const empSel = $('#chEmp');
        if (empSel && empSel.options.length <= 1) {
            const allEmpNames = [...new Set(changeSource.flatMap(ev => [ev.empleado_id, ev.empleado_destino_id].filter(Boolean)))].sort();
            allEmpNames.forEach(e => {
                const opt = document.createElement('option');
                opt.value = e; opt.textContent = e;
                empSel.appendChild(opt);
            });
        }

        const search = ($('#chSearch')?.value || '').toLowerCase();
        const selHotel = $('#chHotel')?.value || 'all';
        const selType = $('#chType')?.value || 'all';
        const selStatus = $('#chStatus')?.value || 'activo';
        const selEmp = $('#chEmp')?.value || 'all';
        
        let filtered = changeSource.filter(ev => ['CAMBIO_TURNO', 'INTERCAMBIO_TURNO', 'INTERCAMBIO_HOTEL'].includes(ev.tipo));
        
        const now = new Date();
        const isoNow = window.isoDate(now);
        const next365 = window.isoDate(new Date(now.getTime() + 365 * 86400000));
        const rangeVal = ($('#chRange')?.value || '').trim();

        if (rangeVal.includes(' a ')) {
            const [s, e] = rangeVal.split(' a ').map(v => v.trim());
            filtered = filtered.filter(ev => ev.fecha_inicio >= s && ev.fecha_inicio <= e);
        } else if (!search && !rangeVal && selStatus === 'activo') {
            filtered = filtered.filter(ev => ev.fecha_inicio >= isoNow && ev.fecha_inicio <= next365);
        }

        const isVisibleActiveChange = (estado) => ['activo', 'aprobada', 'pendiente', ''].includes(String(estado || '').toLowerCase());
        if (selStatus === 'activo') filtered = filtered.filter(ev => isVisibleActiveChange(ev.estado));
        else if (selStatus !== 'all') filtered = filtered.filter(ev => (ev.estado || 'activo') === selStatus);
        if (selHotel !== 'all') filtered = filtered.filter(ev => ev.hotel_origen === selHotel || ev.hotel_destino === selHotel);
        if (selType !== 'all') filtered = filtered.filter(ev => ev.tipo === selType);
        if (selEmp !== 'all') filtered = filtered.filter(ev => ev.empleado_id === selEmp || ev.empleado_destino_id === selEmp);
        
        if (search) {
            filtered = filtered.filter(ev => 
                (ev.empleado_id || '').toLowerCase().includes(search) || 
                (ev.empleado_destino_id || '').toLowerCase().includes(search) || 
                (ev.turno_original || ev.payload?.origen || '').toLowerCase().includes(search) ||
                (ev.turno_nuevo || ev.payload?.destino || '').toLowerCase().includes(search) ||
                (ev.observaciones || '').toLowerCase().includes(search)
            );
        }

        filtered.sort((a,b) => a.fecha_inicio.localeCompare(b.fecha_inicio));

        const next30 = window.isoDate(new Date(now.getTime() + 30 * 86400000));
        const activos = filtered.filter(ev => ['activo', 'aprobada', 'pendiente', ''].includes(String(ev.estado || '').toLowerCase())).length;
        const p30d = filtered.filter(ev => ev.fecha_inicio >= isoNow && ev.fecha_inicio <= next30).length;
        
        const affectedSet = new Set();
        filtered.forEach(ev => {
            if (ev.empleado_id) affectedSet.add(ev.empleado_id);
            if (ev.empleado_destino_id) affectedSet.add(ev.empleado_destino_id);
        });

        if ($('#ch-stat-total')) $('#ch-stat-total').textContent = activos;
        if ($('#ch-stat-30d')) $('#ch-stat-30d').textContent = p30d;
        if ($('#ch-stat-emps')) $('#ch-stat-emps').textContent = affectedSet.size;

        const shiftLabel = (value) => {
            if (window.isInvalidLegacyChangeValue(value)) return '—';
            const raw = String(value || '').trim();
            if (!raw) return '—';
            const norm = window.normalizeShiftValue(raw);
            if (norm === 'M') return 'Mañana';
            if (norm === 'T') return 'Tarde';
            if (norm === 'N') return 'Noche';
            if (norm === 'D') return 'Descanso';
            if (norm === 'TP' || raw === 'T/P') return 'T/P';
            return raw;
        };
        const shiftClass = (value) => {
            const norm = window.normalizeShiftValue(value);
            if (norm) return norm.toLowerCase();
            return 'x';
        };
        const shiftChip = (value) => `<span class="turno-pill-mini ${shiftClass(value)}" style="width:auto; min-width:58px; height:auto; padding:4px 8px; font-size:0.65rem;">${shiftLabel(value)}</span>`;
        // Resuelve un ID o nombre crudo al nombre visible del empleado (sin código interno).
        const empName = (rawId) => {
            if (!rawId) return rawId;
            const norm = window.normalizeId || ((v) => String(v || '').trim().toLowerCase());
            const rawKey = norm(rawId);
            const emps = window.empleadosGlobales || [];
            const found = emps.find(emp => [emp?.id, emp?.nombre, emp?.id_interno, emp?.uuid, emp?.legacy_id]
                .map(norm).filter(Boolean).includes(rawKey));
            return (found && (found.nombre || found.displayName)) || rawId;
        };
        const changeDetail = (ev) => {
            const original = ev.turno_original || ev.payload?.origen || ev.payload?.original_data?.origen;
            const requested = ev.turno_nuevo || ev.payload?.destino || ev.payload?.original_data?.destino;
            if (!original && !requested) return '<span style="color:#94a3b8; font-size:0.75rem; font-weight:700;">Sin detalle</span>';
            return `<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">${shiftChip(original)}<span style="color:#94a3b8; font-weight:900;">â†’</span>${shiftChip(requested)}</div>`;
        };

        // DEDUPLICACIÓN EN PANEL (V12.5.19)
        const intercambiosMap = new Set(filtered.filter(ev => ev.tipo === 'INTERCAMBIO_TURNO').map(ev => `${ev.fecha_inicio}|${ev.empleado_id}|${ev.empleado_destino_id}`));

        tableBody.innerHTML = filtered.map(ev => {
            const dateFmt = window.TurnosDB.fmtDateLegacy(ev.fecha_inicio);
            const typeLabel = ev.tipo === 'CAMBIO_TURNO' ? 'CAMBIO PUNTUAL' : (ev.tipo === 'INTERCAMBIO_TURNO' ? 'INTERCAMBIO' : 'CAMBIO HOTEL');
            const typeClass = ev.tipo === 'CAMBIO_TURNO' ? 'tag-info' : 'tag-warning';
            
            // Determinar estado de integridad
            let integrityLabel = 'OK';
            let integrityClass = 'status-ok';
            
            const tOrig = ev.turno_original || ev.turno_origen;
            const tDest = ev.turno_nuevo || ev.turno_destino;
            const hasLegacy = window.isInvalidLegacyChangeValue(tOrig) || window.isInvalidLegacyChangeValue(tDest);
            const isDuplicate = ev.tipo === 'CAMBIO_TURNO' && intercambiosMap.has(`${ev.fecha_inicio}|${ev.empleado_id}|${ev.empleado_destino_id}`);

            if (isDuplicate) {
                integrityLabel = 'DUPLICADO IGNORADO';
                integrityClass = 'status-warning';
            } else if (hasLegacy) {
                const canReconstruct = (ev.empleado_id && (ev.empleado_destino_id || ev.tipo !== 'INTERCAMBIO_TURNO'));
                integrityLabel = canReconstruct ? 'LEGACY CT / RECONSTRUIDO' : 'LEGACY CT / INCOMPLETO';
                integrityClass = canReconstruct ? 'status-info' : 'status-danger';
            }

            return `
                <tr style="border-bottom:1px solid #f1f5f9; transition:0.2s; ${isDuplicate ? 'opacity:0.6;' : ''}" onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='transparent'" ondblclick="window.editChange('${ev.id}')" title="Doble clic para editar el cambio">
                    <td style="padding:15px; font-weight:700; color:#2563eb;">
                        <button type="button" onclick="event.stopPropagation(); window.editChange('${ev.id}')" title="Editar cambio" style="border:0; background:transparent; color:#2563eb; font:inherit; font-weight:800; padding:0; cursor:pointer;">${dateFmt}</button>
                    </td>
                    <td style="padding:15px; font-size:0.85rem; color:#64748b;">${ev.hotel_origen || '—'}</td>
                    <td style="padding:15px;">
                        <div style="font-weight:800; font-size:0.9rem;">${empName(ev.empleado_id)}${ev.empleado_destino_id ? '<span style="color:#94a3b8; font-weight:400; margin:0 4px;"> â†” </span>' + empName(ev.empleado_destino_id) : ''}</div>
                    </td>
                    <td style="padding:15px;">${changeDetail(ev)}</td>
                    <td style="padding:15px;">
                        <span class="panel-tag ${typeClass}" style="font-size:0.6rem; letter-spacing:0.02em;">${typeLabel}</span>
                        <div class="integrity-badge ${integrityClass}" style="font-size:0.55rem; margin-top:4px; font-weight:800;">${integrityLabel}</div>
                    </td>
                    <td style="padding:15px; font-size:0.8rem; color:#64748b; max-width:200px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${ev.observaciones || '—'}</td>
                    <td style="padding:15px; text-align:center;">
                        <div style="display:flex; gap:6px; justify-content:center;">
                            <button class="btn-icon" onclick="window.editChange('${ev.id}')" title="Gestionar"><i class="fas fa-edit"></i></button>
                            <button class="btn-icon danger" onclick="window.anularChange('${ev.id}')" title="Anular"><i class="fas fa-trash"></i></button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('') || '<tr><td colspan="7" style="padding:3rem; text-align:center; opacity:0.5;">No hay cambios registrados.</td></tr>';

        const upcoming = filtered.filter(ev => ev.fecha_inicio >= isoNow && (ev.estado || 'activo') === 'activo')
                                 .sort((a,b) => a.fecha_inicio.localeCompare(b.fecha_inicio))
                                 .slice(0, 10);
        
        upcomingList.innerHTML = upcoming.map(ev => `
            <div style="padding:12px; border-radius:12px; background:#f8fafc; border:1px solid #e2e8f0;">
                <div style="font-weight:800; font-size:0.8rem; color:#1e293b;">${window.TurnosDB.fmtDateLegacy(ev.fecha_inicio)} · ${ev.hotel_origen}</div>
                <div style="font-size:0.75rem; color:#64748b; margin-top:2px;">${empName(ev.empleado_id)}${ev.empleado_destino_id ? ' â†” ' + empName(ev.empleado_destino_id) : ''}</div>
                <div style="font-size:0.72rem; color:#475569; margin-top:6px; display:flex; gap:6px; align-items:center; flex-wrap:wrap;">${changeDetail(ev)}</div>
            </div>
        `).join('') || '<div style="padding:10px; text-align:center; opacity:0.5; font-size:0.8rem;">No hay cambios próximos.</div>';
    } catch (err) {
        console.error('[CHANGES ERROR]', err);
        if (document.querySelector('#changes-body')) document.querySelector('#changes-body').innerHTML = '<tr><td colspan="7" style="padding:3rem; text-align:center; color:#b91c1c;">Error cargando cambios.</td></tr>';
    }
};

window.clearChangesFilters = () => {
    if ($('#chSearch')) $('#chSearch').value = '';
    if ($('#chStatus')) $('#chStatus').value = 'activo';
    if ($('#chHotel'))  $('#chHotel').value  = 'all';
    if ($('#chType'))   $('#chType').value   = 'all';
    if ($('#chEmp'))    $('#chEmp').value    = 'all';
    if ($('#chRange'))  {
        $('#chRange').value = '';
        if ($('#chRange')._flatpickr) $('#chRange')._flatpickr.clear();
    }
    window.renderChanges();
};

window.ensureChangeEditModal = () => {
    if (document.getElementById('changeEditModal')) return;
    const modal = document.createElement('div');
    modal.id = 'changeEditModal';
    modal.style.cssText = 'position:fixed; inset:0; z-index:9999; display:none; align-items:center; justify-content:center; background:rgba(15,23,42,0.55); backdrop-filter:blur(8px); padding:24px;';
    modal.innerHTML = `
        <form id="changeEditForm" onsubmit="window.saveChangeEdit(event)" style="width:min(760px, calc(100vw - 40px)); max-height:calc(100vh - 48px); overflow:auto; background:#fff; border:1px solid #dbe6f3; border-radius:22px; box-shadow:0 24px 70px rgba(15,23,42,0.28);">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:14px; padding:22px 26px; border-bottom:1px solid #e2e8f0;">
                <div>
                    <h3 id="changeEditTitle" style="margin:0; font-size:1.05rem; font-weight:900; color:#0f172a;">Editar cambio operativo</h3>
                    <p id="changeEditId" style="margin:5px 0 0; font-size:0.72rem; color:#64748b; font-weight:700;"></p>
                </div>
                <button type="button" onclick="window.closeChangeEditModal()" style="width:42px; height:42px; border-radius:14px; border:1px solid #dbe6f3; background:#fff; color:#334155; font-size:1.3rem; cursor:pointer;">&times;</button>
            </div>
            <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:16px; padding:24px 26px;">
                <label style="display:grid; gap:7px; font-size:0.68rem; color:#64748b; font-weight:900; text-transform:uppercase;">Fecha
                    <input id="edit-change-date" type="date" required style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 14px; font-size:0.95rem; font-weight:700;">
                </label>
                <label style="display:grid; gap:7px; font-size:0.68rem; color:#64748b; font-weight:900; text-transform:uppercase;">Hotel
                    <select id="edit-change-hotel" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 14px; font-size:0.95rem; font-weight:700;"></select>
                </label>
                
                <div style="display:grid; gap:7px; font-size:0.68rem; color:#64748b; font-weight:900; text-transform:uppercase;">
                    <span>Solicitante (Origen)</span>
                    <div style="display:flex; gap:8px;">
                        <select id="edit-change-employee-type" onchange="window.toggleEmployeeInput('employee')" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 10px; font-size:0.8rem; font-weight:700; width:110px; background:#fff; cursor:pointer;">
                            <option value="plantilla">Plantilla</option>
                            <option value="manual">Manual</option>
                        </select>
                        <select id="edit-change-employee-select" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 14px; font-size:0.95rem; font-weight:700; flex:1; background:#fff;"></select>
                        <input id="edit-change-employee-text" type="text" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 14px; font-size:0.95rem; font-weight:700; flex:1; display:none;" placeholder="Nombre manual...">
                    </div>
                </div>

                <div style="display:grid; gap:7px; font-size:0.68rem; color:#64748b; font-weight:900; text-transform:uppercase;">
                    <span>Compañero (Sustituye)</span>
                    <div style="display:flex; gap:8px;">
                        <select id="edit-change-target-type" onchange="window.toggleEmployeeInput('target')" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 10px; font-size:0.8rem; font-weight:700; width:110px; background:#fff; cursor:pointer;">
                            <option value="plantilla">Plantilla</option>
                            <option value="manual">Manual/Externo</option>
                        </select>
                        <select id="edit-change-target-select" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 14px; font-size:0.95rem; font-weight:700; flex:1; background:#fff;"></select>
                        <input id="edit-change-target-text" type="text" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 14px; font-size:0.95rem; font-weight:700; flex:1; display:none;" placeholder="Nombre manual...">
                    </div>
                </div>

                <label style="display:grid; gap:7px; font-size:0.68rem; color:#64748b; font-weight:900; text-transform:uppercase;">Turno original
                    <select id="edit-change-origin" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 14px; font-size:0.95rem; font-weight:700;">
                        <option value="">—</option><option value="Mañana">Mañana</option><option value="Tarde">Tarde</option><option value="T/P">T/P</option><option value="Noche">Noche</option><option value="Descanso">Descanso</option>
                    </select>
                </label>
                <label style="display:grid; gap:7px; font-size:0.68rem; color:#64748b; font-weight:900; text-transform:uppercase;">Turno solicitado
                    <select id="edit-change-dest" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 14px; font-size:0.95rem; font-weight:700;">
                        <option value="">—</option><option value="Mañana">Mañana</option><option value="Tarde">Tarde</option><option value="T/P">T/P</option><option value="Noche">Noche</option><option value="Descanso">Descanso</option>
                    </select>
                </label>
                <label style="display:grid; gap:7px; font-size:0.68rem; color:#64748b; font-weight:900; text-transform:uppercase;">Tipo
                    <select id="edit-change-type" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 14px; font-size:0.95rem; font-weight:700;">
                        <option value="INTERCAMBIO_TURNO">Intercambio</option><option value="CAMBIO_TURNO">Cambio puntual</option><option value="INTERCAMBIO_HOTEL">Cambio hotel</option>
                    </select>
                </label>
                <label style="display:grid; gap:7px; font-size:0.68rem; color:#64748b; font-weight:900; text-transform:uppercase;">Estado
                    <select id="edit-change-status" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 14px; font-size:0.95rem; font-weight:700;">
                        <option value="activo">Activo</option><option value="anulado">Anulado</option>
                    </select>
                </label>
                <label style="grid-column:1 / -1; display:grid; gap:7px; font-size:0.68rem; color:#64748b; font-weight:900; text-transform:uppercase;">Horario personalizado (ej: 10:30 - 14:30 / 18:30 - 22:30)
                    <input id="edit-change-horario" type="text" style="height:48px; border:1px solid #d5e1ef; border-radius:14px; padding:0 14px; font-size:0.95rem; font-weight:700;" placeholder="Ej: 10:30 - 14:30 / 18:30 - 22:30 (opcional)">
                </label>
                <label style="grid-column:1 / -1; display:grid; gap:7px; font-size:0.68rem; color:#64748b; font-weight:900; text-transform:uppercase;">Observacion
                    <textarea id="edit-change-obs" rows="3" style="border:1px solid #d5e1ef; border-radius:14px; padding:12px 14px; font-size:0.95rem; font-weight:700; resize:vertical;"></textarea>
                </label>
            </div>
            <div style="display:flex; justify-content:flex-end; gap:10px; padding:18px 26px; border-top:1px solid #e2e8f0; background:#f8fafc;">
                <button type="button" onclick="window.closeChangeEditModal()" class="btn-premium" style="min-height:44px;">Cancelar</button>
                <button id="btnSaveChangeEdit" type="submit" class="btn-premium" style="min-height:44px; background:#2563eb; color:#fff; border-color:#2563eb;">Guardar cambio</button>
            </div>
        </form>
    `;
    document.body.appendChild(modal);
};

window.toggleEmployeeInput = (prefix) => {
    const type = document.getElementById(`edit-change-${prefix}-type`).value;
    const selectEl = document.getElementById(`edit-change-${prefix}-select`);
    const textEl = document.getElementById(`edit-change-${prefix}-text`);
    if (type === 'plantilla') {
        if (selectEl) selectEl.style.display = '';
        if (textEl) { textEl.style.display = 'none'; textEl.required = false; }
    } else {
        if (selectEl) selectEl.style.display = 'none';
        if (textEl) { textEl.style.display = ''; textEl.required = (prefix === 'employee'); }
    }
};

window.closeChangeEditModal = () => {
    const modal = document.getElementById('changeEditModal');
    if (modal) modal.style.display = 'none';
    window._editingChangeEvent = null;
};

window.editChange = async (id) => {
    try {
        window.ensureChangeEditModal();
        const [eventos, hotels, emps] = await Promise.all([
            window.TurnosDB.fetchEventos(),
            window.TurnosDB.getHotels(),
            window.empleadosGlobales || window.TurnosDB.getEmpleados()
        ]);
        if (emps && emps.length > 0) {
            window.empleadosGlobales = emps;
        }
        const ev = (eventos || []).find(item => String(item.id) === String(id));
        if (!ev) throw new Error('No se encontro el cambio seleccionado');
        window._editingChangeEvent = ev;

        const titleLabel = document.getElementById('changeEditTitle');
        if (titleLabel) titleLabel.textContent = 'Editar cambio operativo';

        const hotelSelect = document.getElementById('edit-change-hotel');
        hotelSelect.innerHTML = `<option value="">Sin hotel</option>${(hotels || []).map(h => `<option value="${escapeHtml(h)}">${escapeHtml(h)}</option>`).join('')}`;

        // Populate employee selects
        const empsSorted = [...(emps || [])].sort((a,b) => (a.nombre || '').localeCompare(b.nombre || ''));
        const buildOptions = (list) => {
            return `<option value="">Seleccionar...</option>` + list.map(e => {
                const idInt = e.id_interno ? ` [${e.id_interno}]` : '';
                return `<option value="${e.id}">${e.nombre}${idInt}</option>`;
            }).join('');
        };
        const empSelect = document.getElementById('edit-change-employee-select');
        const targetSelect = document.getElementById('edit-change-target-select');
        if (empSelect) empSelect.innerHTML = buildOptions(empsSorted);
        if (targetSelect) targetSelect.innerHTML = buildOptions(empsSorted);

        const setValue = (fieldId, value) => {
            const field = document.getElementById(fieldId);
            if (field) field.value = value || '';
        };
        const toShiftSelectValue = (value) => {
            const norm = window.normalizeShiftValue ? window.normalizeShiftValue(value) : String(value || '').trim().toUpperCase();
            if (norm === 'M') return 'Mañana';
            if (norm === 'T') return 'Tarde';
            if (norm === 'N') return 'Noche';
            if (norm === 'D') return 'Descanso';
            if (norm === 'TP' || String(value || '').trim() === 'T/P') return 'T/P';
            return value || '';
        };
        setValue('edit-change-date', ev.fecha_inicio || '');
        setValue('edit-change-hotel', ev.hotel_origen || ev.hotel_destino || '');
        setValue('edit-change-origin', toShiftSelectValue(ev.turno_original || ev.payload?.origen || ''));
        setValue('edit-change-dest', toShiftSelectValue(ev.turno_nuevo || ev.payload?.destino || ''));
        setValue('edit-change-horario', ev.payload?.horario || ev.horario || '');
        setValue('edit-change-type', ev.tipo || 'INTERCAMBIO_TURNO');
        setValue('edit-change-status', ev.estado || 'activo');
        setValue('edit-change-obs', ev.observaciones || '');

        const findEmployeeInPlantilla = (empId) => {
            if (!empId) return null;
            const keys = window.getEmployeeKeys ? window.getEmployeeKeys(empId) : [String(empId).trim().toLowerCase()];
            return (emps || []).find(e => {
                const eId = String(e.id || '').trim().toLowerCase();
                const eNombre = String(e.nombre || '').trim().toLowerCase();
                const eIdInt = String(e.id_interno || '').trim().toLowerCase();
                return keys.includes(eId) || keys.includes(eNombre) || keys.includes(eIdInt);
            });
        };

        // Populate Solicitante (Origen) value
        const matchEmp = findEmployeeInPlantilla(ev.empleado_id);
        if (matchEmp) {
            document.getElementById('edit-change-employee-type').value = 'plantilla';
            document.getElementById('edit-change-employee-select').value = matchEmp.id;
            document.getElementById('edit-change-employee-select').style.display = '';
            document.getElementById('edit-change-employee-text').style.display = 'none';
            document.getElementById('edit-change-employee-text').value = '';
        } else {
            document.getElementById('edit-change-employee-type').value = 'manual';
            document.getElementById('edit-change-employee-select').style.display = 'none';
            document.getElementById('edit-change-employee-text').style.display = '';
            document.getElementById('edit-change-employee-text').value = ev.empleado_id || '';
        }

        // Populate Compañero (Sustituye) value
        const matchTarget = findEmployeeInPlantilla(ev.empleado_destino_id);
        if (matchTarget) {
            document.getElementById('edit-change-target-type').value = 'plantilla';
            document.getElementById('edit-change-target-select').value = matchTarget.id;
            document.getElementById('edit-change-target-select').style.display = '';
            document.getElementById('edit-change-target-text').style.display = 'none';
            document.getElementById('edit-change-target-text').value = '';
        } else {
            document.getElementById('edit-change-target-type').value = 'manual';
            document.getElementById('edit-change-target-select').style.display = 'none';
            document.getElementById('edit-change-target-text').style.display = '';
            document.getElementById('edit-change-target-text').value = ev.empleado_destino_id || '';
        }

        const idLabel = document.getElementById('changeEditId');
        if (idLabel) idLabel.textContent = `ID protegido: ${ev.id}`;
        document.getElementById('changeEditModal').style.display = 'flex';
    } catch (err) {
        alert('No se pudo abrir la edicion: ' + err.message);
    }
};

window.saveChangeEdit = async (event) => {
    event.preventDefault();
    const original = window._editingChangeEvent || {};
    const btn = document.getElementById('btnSaveChangeEdit');
    try {
        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Guardando...';
        }
        const fecha = document.getElementById('edit-change-date')?.value;
        const hotel = document.getElementById('edit-change-hotel')?.value || null;

        const empType = document.getElementById('edit-change-employee-type').value;
        const empleado = empType === 'plantilla' 
            ? document.getElementById('edit-change-employee-select').value 
            : document.getElementById('edit-change-employee-text').value.trim();

        const targetType = document.getElementById('edit-change-target-type').value;
        const companero = targetType === 'plantilla' 
            ? document.getElementById('edit-change-target-select').value 
            : (document.getElementById('edit-change-target-text').value.trim() || null);

        const turnoOriginal = document.getElementById('edit-change-origin')?.value || null;
        const turnoNuevo = document.getElementById('edit-change-dest')?.value || null;
        const tipo = document.getElementById('edit-change-type')?.value || original.tipo || 'INTERCAMBIO_TURNO';
        const estado = document.getElementById('edit-change-status')?.value || 'activo';
        const observaciones = document.getElementById('edit-change-obs')?.value?.trim() || null;
        
        if (!fecha || !empleado) throw new Error('Fecha y solicitante son obligatorios');

        await window.TurnosDB.upsertEvento({
            ...original,
            tipo,
            empleado_id: empleado,
            empleado_destino_id: companero,
            hotel_origen: hotel,
            hotel_destino: hotel,
            fecha_inicio: fecha,
            fecha_fin: fecha,
            turno_original: turnoOriginal,
            turno_nuevo: turnoNuevo,
            estado,
            observaciones,
            payload: {
                ...(original.payload || {}),
                origen: turnoOriginal,
                destino: turnoNuevo,
                horario: document.getElementById('edit-change-horario')?.value?.trim() || null,
                edited_from_admin: true,
                edited_at: new Date().toISOString()
            }
        });

        window.closeChangeEditModal();
        await window.renderChanges();
    } catch (err) {
        alert('Error guardando cambio: ' + err.message);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Guardar cambio';
        }
    }
};

window.anularChange = async (id) => {
    if (!confirm("¿Estás seguro de anular este cambio operativo?")) return;
    try {
        const eventos = await window.TurnosDB.fetchEventos();
        const evento = (eventos || []).find(ev => String(ev.id) === String(id));
        const peticionId = evento?.payload?.peticion_id;
        await window.TurnosDB.anularEvento(id);
        if (peticionId) await window.TurnosDB.actualizarEstadoPeticion(peticionId, 'anulada');
        alert("Cambio anulado correctamente.");
        window.renderChanges();
    } catch (err) { alert("Error al anular: " + err.message); }
};

window.openNewChangeModal = async () => {
    try {
        window.ensureChangeEditModal();
        const [hotels, emps] = await Promise.all([
            window.TurnosDB.getHotels(),
            window.empleadosGlobales || window.TurnosDB.getEmpleados()
        ]);
        if (emps && emps.length > 0) {
            window.empleadosGlobales = emps;
        }

        window._editingChangeEvent = null;

        const titleLabel = document.getElementById('changeEditTitle');
        if (titleLabel) titleLabel.textContent = 'Añadir cambio operativo';

        const idLabel = document.getElementById('changeEditId');
        if (idLabel) idLabel.textContent = 'Registro manual de cambio';

        // Hotel select
        const hotelSelect = document.getElementById('edit-change-hotel');
        const selectedHotel = document.getElementById('chHotel')?.value || 'all';
        hotelSelect.innerHTML = `<option value="">Sin hotel</option>${(hotels || []).map(h => `<option value="${escapeHtml(h)}" ${h === selectedHotel && selectedHotel !== 'all' ? 'selected' : ''}>${escapeHtml(h)}</option>`).join('')}`;

        // Populate employee selects
        const empsSorted = [...(emps || [])].sort((a,b) => (a.nombre || '').localeCompare(b.nombre || ''));
        const buildOptions = (list) => {
            return `<option value="">Seleccionar...</option>` + list.map(e => {
                const idInt = e.id_interno ? ` [${e.id_interno}]` : '';
                return `<option value="${e.id}">${e.nombre}${idInt}</option>`;
            }).join('');
        };
        const empSelect = document.getElementById('edit-change-employee-select');
        const targetSelect = document.getElementById('edit-change-target-select');
        if (empSelect) empSelect.innerHTML = buildOptions(empsSorted);
        if (targetSelect) targetSelect.innerHTML = buildOptions(empsSorted);

        // Default date
        const dateVal = document.getElementById('chRange')?.value || '';
        let defaultDate = window.isoDate ? window.isoDate(new Date()) : new Date().toISOString().split('T')[0];
        if (dateVal.includes(' a ')) {
            defaultDate = dateVal.split(' a ')[0].trim();
        }
        const dateInput = document.getElementById('edit-change-date');
        if (dateInput) dateInput.value = defaultDate;

        // Reset types to plantilla
        document.getElementById('edit-change-employee-type').value = 'plantilla';
        document.getElementById('edit-change-employee-select').style.display = '';
        document.getElementById('edit-change-employee-text').style.display = 'none';
        document.getElementById('edit-change-employee-text').value = '';
        document.getElementById('edit-change-employee-select').value = '';

        document.getElementById('edit-change-target-type').value = 'plantilla';
        document.getElementById('edit-change-target-select').style.display = '';
        document.getElementById('edit-change-target-text').style.display = 'none';
        document.getElementById('edit-change-target-text').value = '';
        document.getElementById('edit-change-target-select').value = '';

        // Reset other fields
        document.getElementById('edit-change-origin').value = '';
        document.getElementById('edit-change-dest').value = '';
        document.getElementById('edit-change-type').value = 'INTERCAMBIO_TURNO';
        document.getElementById('edit-change-status').value = 'activo';
        document.getElementById('edit-change-obs').value = '';

        document.getElementById('changeEditModal').style.display = 'flex';
    } catch (err) {
        alert('No se pudo abrir el modal: ' + err.message);
    }
};

// ==========================================
// MÓDULO: SOLICITUDES (RESTAURADO)
// ==========================================
window.renderRequests = async () => {
    try {
        console.log("[ADMIN] Iniciando renderRequests...");
        const container = $('#changes-content');
        if (!container) return;

        if (!window._requestsFilter)       window._requestsFilter = 'pendiente';
        if (!window._requestsHotelFilter)  window._requestsHotelFilter = 'all';
        if (!window._requestsTipoFilter)   window._requestsTipoFilter = 'all';
        if (!window._requestsEmpFilter)    window._requestsEmpFilter = 'all';
        if (!window._requestsSearchFilter) window._requestsSearchFilter = '';
        if (!window._requestsDateStart)    window._requestsDateStart = '';
        if (!window._requestsDateEnd)      window._requestsDateEnd = '';

        const data = await window.TurnosDB.fetchPeticiones();
        console.log("[ADMIN] Peticiones recibidas:", data.length);

        const hotels = [...new Set(data.map(r => r.hotel).filter(Boolean))].sort();
        const empleados = [...new Set(data.flatMap(r => [r.solicitante, r.companero].filter(Boolean)))].sort();

        container.innerHTML = `
            <div class="requests-toolbar" style="display:flex; flex-wrap:wrap; gap:10px; align-items:center; margin-bottom:14px; background:white; padding:16px 20px; border-radius:18px; border:1px solid #e2e8f0; box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
                <div style="font-size:0.75rem; font-weight:800; color:#64748b; text-transform:uppercase; letter-spacing:0.05em; margin-right:4px;">🔎 Filtros:</div>
                
                <!-- Estado -->
                <div style="display:flex; align-items:center; gap:6px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:4px 10px;">
                    <span style="font-size:0.85rem;">📋</span>
                    <select id="requestsFilter" style="border:none; background:transparent; font-weight:700; color:#1e293b; font-size:0.83rem; outline:none; cursor:pointer;" onchange="window._requestsFilter = this.value; window.applyRequestsFilters()">
                        <option value="all" ${window._requestsFilter === 'all' ? 'selected' : ''}>Todas las solicitudes</option>
                        <option value="pendiente" ${window._requestsFilter === 'pendiente' ? 'selected' : ''}>⏳ Pendientes</option>
                        <option value="aprobada" ${window._requestsFilter === 'aprobada' ? 'selected' : ''}>✅ Aprobadas</option>
                        <option value="rechazada" ${window._requestsFilter === 'rechazada' ? 'selected' : ''}>❌ Rechazadas</option>
                    </select>
                </div>

                <!-- Hotel -->
                <div style="display:flex; align-items:center; gap:6px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:4px 10px;">
                    <span style="font-size:0.85rem;">🏨</span>
                    <select id="requestsHotelFilter" style="border:none; background:transparent; font-weight:700; color:#1e293b; font-size:0.83rem; outline:none; cursor:pointer;" onchange="window._requestsHotelFilter = this.value; window.applyRequestsFilters()">
                        <option value="all">Todos los hoteles</option>
                        ${hotels.map(h => `<option value="${escapeHtml(h)}" ${window._requestsHotelFilter === h ? 'selected' : ''}>${escapeHtml(h)}</option>`).join('')}
                    </select>
                </div>

                <!-- Tipo -->
                <div style="display:flex; align-items:center; gap:6px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:4px 10px;">
                    <span style="font-size:0.85rem;">🔄</span>
                    <select id="requestsTipoFilter" style="border:none; background:transparent; font-weight:700; color:#1e293b; font-size:0.83rem; outline:none; cursor:pointer;" onchange="window._requestsTipoFilter = this.value; window.applyRequestsFilters()">
                        <option value="all" ${window._requestsTipoFilter === 'all' ? 'selected' : ''}>Cualquier tipo</option>
                        <option value="intercambio" ${window._requestsTipoFilter === 'intercambio' ? 'selected' : ''}>Intercambio mutuo</option>
                        <option value="cambio" ${window._requestsTipoFilter === 'cambio' ? 'selected' : ''}>Cambio de turno</option>
                    </select>
                </div>

                <!-- Empleado -->
                <div style="display:flex; align-items:center; gap:6px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:4px 10px;">
                    <span style="font-size:0.85rem;">👤</span>
                    <select id="requestsEmpFilter" style="border:none; background:transparent; font-weight:700; color:#1e293b; font-size:0.83rem; outline:none; cursor:pointer;" onchange="window._requestsEmpFilter = this.value; window.applyRequestsFilters()">
                        <option value="all">Todos los empleados</option>
                        ${empleados.map(e => `<option value="${escapeHtml(e)}" ${window._requestsEmpFilter === e ? 'selected' : ''}>${escapeHtml(e)}</option>`).join('')}
                    </select>
                </div>

                <!-- Fecha Desde -->
                <div style="display:flex; align-items:center; gap:6px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:4px 10px;" title="Desde fecha">
                    <span style="font-size:0.85rem;">📅</span>
                    <input type="date" id="requestsDateStart" value="${escapeHtml(window._requestsDateStart)}" style="border:none; background:transparent; font-weight:700; color:#1e293b; font-size:0.83rem; outline:none; width:120px;" onchange="window._requestsDateStart = this.value; window.applyRequestsFilters()">
                </div>

                <!-- Fecha Hasta -->
                <div style="display:flex; align-items:center; gap:6px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:4px 10px;" title="Hasta fecha">
                    <span style="font-size:0.85rem;">📅</span>
                    <input type="date" id="requestsDateEnd" value="${escapeHtml(window._requestsDateEnd)}" style="border:none; background:transparent; font-weight:700; color:#1e293b; font-size:0.83rem; outline:none; width:120px;" onchange="window._requestsDateEnd = this.value; window.applyRequestsFilters()">
                </div>

                <!-- Búsqueda libre -->
                <div style="display:flex; align-items:center; gap:6px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:4px 10px;">
                    <span style="font-size:0.85rem;">🔎</span>
                    <input type="text" id="requestsSearchFilter" placeholder="Buscar..." value="${escapeHtml(window._requestsSearchFilter)}" style="border:none; background:transparent; font-weight:700; color:#1e293b; font-size:0.83rem; outline:none; width:120px;" oninput="window._requestsSearchFilter = this.value; window.applyRequestsFilters()">
                </div>

                <!-- Botón Limpiar -->
                <button onclick="window.clearRequestsFilters()" style="border:none; background:rgba(239,68,68,0.1); color:#ef4444; padding:6px 12px; border-radius:8px; font-weight:800; font-size:0.78rem; cursor:pointer; margin-left:auto;">✕ Limpiar</button>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; padding:0 4px;">
                <div id="requestsFilterSummary" style="font-size:0.78rem; color:#64748b; font-weight:500;"></div>
                <div id="requestsCount" style="font-size:0.85rem; font-weight:700; color:#0ea5e9;">0 resultados</div>
            </div>

            <div id="requests-list"></div>
        `;

        window._rawRequestsData = data;
        window.applyRequestsFilters();

    } catch (e) {
        console.error("[ADMIN ERROR] renderRequests:", e);
        container.innerHTML = '<div style="padding:2rem; color:red; font-weight:800;">❌ Error cargando solicitudes: ' + e.message + '</div>';
    }
};

window.applyRequestsFilters = () => {
    const data = window._rawRequestsData || [];
    const status = window._requestsFilter || 'all';
    const hotel = window._requestsHotelFilter || 'all';
    const tipo = window._requestsTipoFilter || 'all';
    const empleado = window._requestsEmpFilter || 'all';
    const dateStart = window._requestsDateStart || '';
    const dateEnd = window._requestsDateEnd || '';
    const search = (window._requestsSearchFilter || '').toLowerCase().trim();

    const filtered = data.filter(req => {
        if (status !== 'all' && req.estado !== status) return false;
        if (hotel !== 'all' && req.hotel !== hotel) return false;
        if (tipo === 'intercambio' && !req.companero) return false;
        if (tipo === 'cambio' && req.companero) return false;
        if (empleado !== 'all' && req.solicitante !== empleado && req.companero !== empleado) return false;

        if (dateStart || dateEnd) {
            const createdDate = req.created_at ? req.created_at.slice(0, 10) : '';
            const shiftDates = Array.isArray(req.fechas) ? req.fechas.map(f => f.fecha).filter(Boolean) : [];
            const allDates = [createdDate, ...shiftDates];

            const matchesDate = allDates.some(d => {
                if (!d) return false;
                if (dateStart && d < dateStart) return false;
                if (dateEnd && d > dateEnd) return false;
                return true;
            });
            if (!matchesDate) return false;
        }

        if (search) {
            const haystack = [req.solicitante, req.companero, req.hotel, req.observaciones, req.motivo, req.observacion]
                .filter(Boolean).join(' ').toLowerCase();
            if (!haystack.includes(search)) return false;
        }
        return true;
    });

    const countEl = $('#requestsCount');
    if (countEl) countEl.textContent = `${filtered.length} resultados`;

    const summaryParts = [];
    if (status !== 'all') summaryParts.push(`Estado: <strong>${status}</strong>`);
    if (hotel !== 'all') summaryParts.push(`Hotel: <strong>${hotel}</strong>`);
    if (tipo !== 'all') summaryParts.push(`Tipo: <strong>${tipo}</strong>`);
    if (empleado !== 'all') summaryParts.push(`Empleado: <strong>${empleado}</strong>`);
    if (dateStart) summaryParts.push(`Desde: <strong>${dateStart}</strong>`);
    if (dateEnd) summaryParts.push(`Hasta: <strong>${dateEnd}</strong>`);
    if (search) summaryParts.push(`Texto: <strong>"${search}"</strong>`);
    const summaryEl = $('#requestsFilterSummary');
    if (summaryEl) summaryEl.innerHTML = summaryParts.length ? '🔎 ' + summaryParts.join(' &nbsp;·&nbsp; ') : '';

    const listContainer = $('#requests-list');
    if (!listContainer) return;

    if (filtered.length === 0) {
        listContainer.innerHTML = `
            <div style="padding:4rem; text-align:center; opacity:0.5; background:white; border-radius:16px; border:1px solid #e2e8f0;">
                <div style="font-size:2.5rem; margin-bottom:0.5rem;">📫</div>
                <div style="font-weight:700; font-size:1.1rem; color:#1e293b;">No hay solicitudes que coincidan con el filtro</div>
                <p style="font-size:0.85rem; margin-top:0.4rem; color:#64748b;">Prueba a cambiar los filtros o <a href="#" onclick="window.clearRequestsFilters(); return false;" style="color:#0ea5e9; text-decoration:underline;">límpialos todos</a>.</p>
            </div>`;
        return;
    }

    listContainer.innerHTML = filtered.map(req => {
        const statusLabel = req.estado === 'pendiente' ? 'Pendiente' : (req.estado === 'aprobada' ? 'Aprobada' : 'Rechazada');
        const statusColor = req.estado === 'pendiente' ? '#f59e0b' : (req.estado === 'aprobada' ? '#10b981' : '#ef4444');
        const borderCol = req.estado === 'pendiente' ? '#f59e0b' : (req.estado === 'aprobada' ? '#10b981' : '#ef4444');

        return `
            <div class="request-card-admin" style="background:white; border:1px solid #e2e8f0; border-radius:16px; padding:20px; margin-bottom:16px; box-shadow:0 4px 6px -1px rgba(0,0,0,0.05); border-left:6px solid ${borderCol};">
                <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                    <div>
                        <div style="display:flex; align-items:center; gap:8px;">
                            <div style="font-size:0.7rem; font-weight:800; color:#0ea5e9; text-transform:uppercase;">${req.hotel || 'CENTRO SIN DEFINIR'}</div>
                            <span style="font-size:0.65rem; padding:2px 8px; border-radius:10px; background:${statusColor}22; color:${statusColor}; font-weight:800; text-transform:uppercase;">${statusLabel}</span>
                        </div>
                        <h3 style="font-size:1.1rem; font-weight:800; margin:4px 0;">${req.solicitante} ${req.companero ? '& ' + req.companero : ''}</h3>
                        <div style="font-size:0.8rem; color:#64748b;">Solicitado el ${new Date(req.created_at).toLocaleString('es-ES')}</div>
                    </div>
                    ${req.estado === 'pendiente' ? `
                        <div style="display:flex; gap:8px;">
                            <button onclick="window.handleRequestAction('${req.id}', 'rechazada')" style="background:#fee2e2; color:#991b1b; border:none; padding:8px 16px; border-radius:8px; font-weight:700; cursor:pointer;">Denegar</button>
                            <button onclick="window.handleRequestAction('${req.id}', 'aprobada')" style="background:#dcfce7; color:#166534; border:none; padding:8px 16px; border-radius:8px; font-weight:700; cursor:pointer;">Aprobar</button>
                        </div>
                    ` : `
                        <button onclick="window.handleRequestAction('${req.id}', 'pendiente')" style="background:#f1f5f9; color:#475569; border:none; padding:8px 16px; border-radius:8px; font-weight:700; cursor:pointer;">Resetear a Pendiente</button>
                    `}
                </div>
                <div style="margin-top:16px; display:grid; grid-template-columns:repeat(auto-fill, minmax(200px, 1fr)); gap:12px;">
                    ${(req.fechas || []).map(f => `
                        <div style="background:#f8fafc; padding:12px; border-radius:12px; border:1px solid #e2e8f0;">
                            <div style="font-weight:800; font-size:0.85rem;">📅 ${f.fecha}</div>
                            <div style="font-size:0.8rem; color:#64748b; margin-top:2px;">${f.origen || 'BASE'} â†’ ${f.destino}</div>
                        </div>
                    `).join('')}
                </div>
                ${(function() {
                    const _motivo = req.motivo || req.observacion || req.comentario || req.observaciones
                        || (req.payload && (req.payload.motivo || req.payload.observacion || req.payload.comentario))
                        || '';
                    const _obsAdmin = req.observacion_admin || req.nota_admin
                        || (req.payload && req.payload.observacion_admin)
                        || '';
                    if (!_motivo && !_obsAdmin) return '';
                    let _html = '<div style="margin-top:12px; padding:12px 14px; background:#f1f5f9; border-radius:10px; border-left:3px solid #cbd5e1; font-size:0.8rem;">';
                    if (_motivo) {
                        _html += '<div style="margin-bottom:' + (_obsAdmin ? '8px' : '0') + ';">'
                            + '<span style="display:block; font-weight:800; color:#475569; font-size:0.68rem; text-transform:uppercase; letter-spacing:0.06em; margin-bottom:3px;">Motivo / Notas</span>'
                            + '<span style="color:#0f172a; font-weight:600;">' + escapeHtml(_motivo) + '</span>'
                            + '</div>';
                    }
                    if (_obsAdmin) {
                        _html += '<div>'
                            + '<span style="display:block; font-weight:800; color:#0ea5e9; font-size:0.68rem; text-transform:uppercase; letter-spacing:0.06em; margin-bottom:3px;">Observación admin</span>'
                            + '<span style="color:#334155;">' + escapeHtml(_obsAdmin) + '</span>'
                            + '</div>';
                    }
                    _html += '</div>';
                    return _html;
                }())}
            </div>
        `;
    }).join('');
};

window.clearRequestsFilters = () => {
    window._requestsFilter       = 'all';
    window._requestsHotelFilter  = 'all';
    window._requestsTipoFilter   = 'all';
    window._requestsEmpFilter    = 'all';
    window._requestsSearchFilter = '';
    window._requestsDateStart    = '';
    window._requestsDateEnd      = '';
    
    if ($('#requestsFilter'))       $('#requestsFilter').value       = 'all';
    if ($('#requestsHotelFilter'))  $('#requestsHotelFilter').value  = 'all';
    if ($('#requestsTipoFilter'))   $('#requestsTipoFilter').value   = 'all';
    if ($('#requestsEmpFilter'))    $('#requestsEmpFilter').value    = 'all';
    if ($('#requestsSearchFilter')) $('#requestsSearchFilter').value = '';
    if ($('#requestsDateStart'))    $('#requestsDateStart').value    = '';
    if ($('#requestsDateEnd'))      $('#requestsDateEnd').value      = '';
    
    window.applyRequestsFilters();
};

window.handleRequestAction = async (id, newState) => {
    if (!confirm(`¿Estás seguro de marcar como ${newState}?`)) return;
    try {
        if (newState === 'aprobada') {
            const allReqs = await window.TurnosDB.fetchPeticiones().catch(() => []);
            const req = allReqs.find(r => String(r.id) === String(id));
            if (req) {
                const emps = window.empleadosGlobales || await window.TurnosDB.getEmpleados().catch(() => []);
                const solEmp = emps.find(e => window.normalizeId(e.id || e.nombre) === window.normalizeId(req.solicitante));
                const compEmp = emps.find(e => window.normalizeId(e.id || e.nombre) === window.normalizeId(req.companero));
                const fechas = req.fechas || [];
                for (const f of fechas) {
                    const targetDate = f.fecha || f.fecha_inicio;
                    if (solEmp && window.TurnosRules?.isEmployeeTerminated && window.TurnosRules.isEmployeeTerminated(solEmp, targetDate)) {
                        alert(`No se puede aprobar la solicitud: El solicitante ${solEmp.nombre || solEmp.id} cesó en la empresa el ${solEmp.fecha_baja}.`);
                        return;
                    }
                    if (compEmp && window.TurnosRules?.isEmployeeTerminated && window.TurnosRules.isEmployeeTerminated(compEmp, targetDate)) {
                        alert(`No se puede aprobar la solicitud: El compañero ${compEmp.nombre || compEmp.id} cesó en la empresa el ${compEmp.fecha_baja}.`);
                        return;
                    }
                }
            }
        }
        await window.TurnosDB.actualizarEstadoPeticion(id, newState);
        alert('Solicitud actualizada.');
        window.renderRequests();
    } catch (e) { alert('Error: ' + e.message); }
};

// ==========================================
// MÓDULO: FICHA EMPLEADO HELPERS (RESTAURADO)
// ==========================================
window.enableEmployeeProfileEdit = () => {
    window._employeeProfileTab = 'config';
    window.renderEmployeeProfile();
};

window.setEmployeeProfileTab = (tab) => {
    window._employeeProfileTab = tab;
    window.renderEmployeeProfile();
};

window.moveEmployeeProfilePeriod = (direction) => {
    const current = new Date(`${window._employeeProfileDate || window.isoDate(new Date())}T12:00:00`);
    current.setMonth(current.getMonth() + direction);
    window._employeeProfileDate = window.isoDate(current);
    window.renderEmployeeProfile();
};

window.saveEmployeeProfileInline = async () => {
    const empId = window._employeeProfileId;
    if (!empId) return;
    const nombre = $('#edit-emp-nombre')?.value;
    const hotel = $('#edit-emp-hotel')?.value;
    const puesto = $('#edit-emp-puesto')?.value;
    const vacAnuales = Number($('#edit-emp-vac-anuales')?.value || 44);
    const vacAjuste = Number($('#edit-emp-vac-ajuste')?.value || 0);
    
    try {
        const { error } = await window.supabase.from('empleados').update({
            nombre, 
            hotel_id: hotel, 
            puesto,
            vacaciones_anuales: vacAnuales,
            ajuste_vacaciones_dias: vacAjuste
        }).eq('id', empId);
        if (error) throw error;
        alert('Ficha actualizada correctamente.');
        await window.populateEmployees();
        window.renderEmployeeProfile();
    } catch (e) { alert('Error al guardar: ' + e.message); }
};

// --- SOPORTE LEGACY / EXCEL SOURCE ---
window.loadAdminExcelSourceRows = async () => {
    if (window._cachedExcelSource) return window._cachedExcelSource;
    return {};
};

// 1.1 HELPER DE FECHAS ROBUSTO (UNIFICADO)
window.isoDate = (value) => {
    if (value === null || value === undefined || value === '') return null;
    
    // Si ya es un objeto Date
    if (value instanceof Date) {
        if (isNaN(value.getTime())) return null;
        const y = value.getFullYear();
        const m = String(value.getMonth() + 1).padStart(2, '0');
        const d = String(value.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    
    const s = String(value).trim();
    
    // ISO YYYY-MM-DD...
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    
    // Formato dd/mm/yyyy o dd-mm-yyyy
    const dmyMatch = s.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{2,4})$/);
    if (dmyMatch) {
        const day = dmyMatch[1].padStart(2, '0');
        const month = dmyMatch[2].padStart(2, '0');
        let year = dmyMatch[3];
        if (year.length === 2) year = (Number(year) > 50 ? '19' : '20') + year;
        return `${year}-${month}-${day}`;
    }
    
    // Fallback normalizador si existe en resolver
    if (window.normalizeDate && value !== s) return window.normalizeDate(value);

    console.warn('[isoDate] Valor de fecha no reconocido:', value);
    return null;
};

// 1.2 HELPERS DE FECHAS Y OPERATIVA
window.getMonday = (date) => {
    const d = new Date(date);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(d.setDate(diff));
};

window.addIsoDays = (iso, n) => {
    if (!iso) return null;
    const d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return window.isoDate(d);
};

window.getFechasSemana = (lunesIso) => {
    return Array.from({ length: 7 }, (_, i) => window.addIsoDays(lunesIso, i));
};

window.openEmpDrawer = (id) => {
    window._employeeProfileId = id;
    window._employeeProfileDate = window._employeeProfileDate || window.isoDate(new Date());
    window._employeeProfileTab = window._employeeProfileTab || 'overview';
    window.renderEmployeeProfile?.();
};

// 1.2 SISTEMA DE DIAGNÓSTICO VISUAL DE ERRORES
window.showDiagnostic = (error, source = 'Error Global') => {
    const overlay = $('#diagnostic-overlay');
    if (!overlay) return;

    const message = error.message || String(error);
    const stack = error.stack || '';
    
    // Extraer archivo y línea (simplificado)
    const stackLines = stack.split('\n');
    const firstLine = stackLines[0] || '';
    const secondLine = stackLines[1] || ''; // Suele contener la ubicación real
    const locMatch = secondLine.match(/at\s+(.+)\s+\((.+):(\d+):(\d+)\)/) || secondLine.match(/at\s+(.+):(\d+):(\d+)/);
    
    let location = 'Desconocida';
    if (locMatch) {
        const file = locMatch[2] || locMatch[1];
        const line = locMatch[3] || locMatch[2];
        location = `${file.split('/').pop()} : L${line}`;
    }

    // Mapeo de módulos
    let module = 'Desconocido';
    let section = null;
    if (stack.includes('renderDashboard')) { module = 'Dashboard'; section = 'home'; }
    else if (stack.includes('renderEmployeeProfile')) { module = 'Ficha Empleado'; section = 'employees'; }
    else if (stack.includes('renderExcelView')) { module = 'Modo Excel'; section = 'excel'; }
    else if (stack.includes('renderPreview')) { module = 'Vista Previa'; section = 'preview'; }
    else if (stack.includes('publishToSupabase')) { module = 'Publicación'; }
    else if (message.includes('isoDate')) { module = 'Sistema (Fechas)'; }

    $('#diag-module-tag').textContent = `${module} [${location}]`;
    $('#diag-message').textContent = message;
    $('#diag-stack').textContent = stack || 'Sin traza disponible';
    
    const modBtn = $('#diag-module-btn');
    if (section && window.switchSection) {
        modBtn.style.display = 'block';
        modBtn.onclick = () => {
            window.switchSection(section);
            overlay.style.display = 'none';
        };
        modBtn.textContent = `Ir a sección: ${module}`;
    } else {
        modBtn.style.display = 'none';
    }

    overlay.style.display = 'block';
    console.error('[DIAGNÓSTICO]', { module, message, location, stack });
};

window.copyDiagnostic = () => {
    const text = `ERROR DIAGNÓSTICO\nMódulo: ${$('#diag-module-tag').textContent}\nMensaje: ${$('#diag-message').textContent}\nStack: ${$('#diag-stack').textContent}`;
    navigator.clipboard.writeText(text).then(() => alert('Copiado al portapapeles'));
};

window.addEventListener('error', (e) => {
    // Evitar bucles
    if (e.message.includes('showDiagnostic')) return;
    window.showDiagnostic(e.error || e.message);
});

window.addEventListener('unhandledrejection', (e) => {
    window.showDiagnostic(e.reason || 'Rechazo de promesa desconocido');
});

// Nota: Los helpers normalizeId, normalizeDate, normalizeTipo, etc. ahora son globales 
// y residen en shift-resolver.js para evitar discrepancias.

window.addLog = (msg, type = 'info') => {
    const bodies = [$('#logBody'), $('#homeLogBody')];
    const time = new Date().toLocaleTimeString();
    
    bodies.forEach(body => {
        if (!body) return;
        const line = document.createElement('div');
        line.className = `log-line log-${type}`;
        line.style.borderLeft = `3px solid ${type === 'ok' ? '#10e898' : (type === 'warn' ? '#ff9800' : (type === 'error' ? '#ff5f57' : 'var(--accent)'))}`;
        line.style.padding = '5px 10px';
        line.style.fontSize = '0.75rem';
        line.style.marginBottom = '2px';
        line.textContent = `> ${window.cleanLogText(msg)} [${time}]`;
        
        if (body.id === 'homeLogBody') {
            body.prepend(line);
        } else {
            body.appendChild(line);
            body.scrollTop = body.scrollHeight;
        }
    });
};

// Ficha profesional de empleado: modelo visual + render del panel.
window.employeeDateLabel = (iso, options = {}) => {
    if (!iso) return '&mdash;';
    return new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', options);
};

window.employeeEventDateRange = (ev) => {
    const start = String(ev?.fecha_inicio || ev?.fecha || '').slice(0, 10);
    const end = String(ev?.fecha_fin || start || '').slice(0, 10);
    return `${start || '&mdash;'} - ${end || 'abierta'}`;
};

window.employeeShiftClass = (value, incidencia = null) => {
    const type = String(incidencia || '').toUpperCase();
    if (type === 'VAC') return 'vac';
    if (type === 'BAJA' || type === 'PERM') return 'baja';
    const code = window.normalizePreviewTurno ? window.normalizePreviewTurno(value || '') : String(value || '').toUpperCase();
    if (code === 'M') return 'm';
    if (code === 'T') return 't';
    if (code === 'TP') return 'tp';
    if (code === 'N') return 'n';
    if (code === 'D') return 'd';
    return 'x';
};

window.employeeShiftLabel = (item) => {
    if (!item) return '&mdash;';
    if (item.conflicto) return 'Conflicto';
    if (item.incidencia === 'VAC') return 'Vacaciones';
    if (item.incidencia === 'BAJA') return 'Baja';
    if (item.incidencia === 'PERM') return 'Permiso';
    if (item.incidencia === 'OTRO') return 'Otra ausencia';
    const raw = item.turno || item.turnoBase || item.turno_base || '';
    if (!raw) return '&mdash;';
    const key = window.normalizePreviewTurno ? window.normalizePreviewTurno(raw) : String(raw).toUpperCase();
    return ({ M: 'Mañana', T: 'Tarde', N: 'Noche', D: 'Descanso', TP: 'T/P' }[key]) || raw;
};

window.employeeFormatNumber = (value) => {
    if (value === 0) return '0';
    if (value === null || typeof value === 'undefined' || value === '') return '&mdash;';
    return escapeHtml(value);
};

window.employeeAvatar = (name) => {
    const initials = String(name || '?')
        .split(' ')
        .filter(n => n)
        .map(n => n[0].toUpperCase())
        .slice(0, 2)
        .join('');
    return `<div class="emp-avatar">${initials}</div>`;
};

window.employeeIcon = (key) => {
    const icons = {
        hotel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>',
        role: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><polyline points="16 11 18 13 22 9"></polyline></svg>',
        status: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
        laboral: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"></rect><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path></svg>',
        contacto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>',
        notas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>',
        vacaciones: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8z"></path><path d="M12 7v5l3 3"></path></svg>',
        descansos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"></path><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path><line x1="6" y1="1" x2="6" y2="4"></line><line x1="10" y1="1" x2="10" y2="4"></line><line x1="14" y1="1" x2="14" y2="4"></line></svg>',
        cambios: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"></polyline><line x1="4" y1="20" x2="21" y2="3"></line><polyline points="21 16 21 21 16 21"></polyline><line x1="15" y1="15" x2="21" y2="21"></line><line x1="4" y1="4" x2="9" y2="9"></line></svg>',
        eventos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>',
        profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>',
        id: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"></rect><line x1="7" y1="8" x2="17" y2="8"></line><line x1="7" y1="12" x2="17" y2="12"></line><line x1="7" y1="16" x2="13" y2="16"></line></svg>',
        person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>',
        briefcase: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"></rect><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path></svg>',
        calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>',
        phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>',
        mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>',
        toggle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="5" width="22" height="14" rx="7" ry="7"></rect><circle cx="16" cy="12" r="3"></circle></svg>'
    };
    return icons[key] || '';
};

window.employeeCalendarRange = (fechaReferencia, mode = 'month') => {
    const ref = new Date(`${fechaReferencia || window.isoDate(new Date())}T12:00:00`);
    const dates = [];
    if (mode === 'month') {
        const first = new Date(ref.getFullYear(), ref.getMonth(), 1);
        let cursor = new Date(first);
        const day = cursor.getDay(); // 0: dom, 1: lun
        const diff = day === 0 ? 6 : day - 1;
        cursor.setDate(cursor.getDate() - diff);
        for (let i = 0; i < 42; i++) {
            dates.push(window.isoDate(cursor));
            cursor.setDate(cursor.getDate() + 1);
        }
        return dates;
    }
    const monday = window.getMonday ? window.getMonday(ref) : new Date(ref);
    for (let i = 0; i < 7; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        dates.push(window.isoDate(d));
    }
    return dates;
};

window.calcularCondicionesEmpleado = (empleadoId) => {
    const profile = (window.empleadosGlobales || []).find(e => window.normalizeId(e.id) === window.normalizeId(empleadoId) || window.normalizeId(e.nombre) === window.normalizeId(empleadoId));
    if (!profile) return null;

    const hoy = new Date();
    const currentYear = hoy.getFullYear();
    const startOfYear = new Date(currentYear, 0, 1);
    
    const altaISO = profile.fecha_alta || profile.antiguedad || window.isoDate(hoy);
    const alta = new Date(`${altaISO}T12:00:00`);
    
    const inicioCalculoVac = alta > startOfYear ? alta : startOfYear;
    const diasEnAnio = Math.max(0, Math.floor((hoy - inicioCalculoVac) / (1000 * 60 * 60 * 24)) + 1);
    const diasTotales = Math.max(0, Math.floor((hoy - alta) / (1000 * 60 * 60 * 24)) + 1);

    const esFijo = window.normalizeId(profile.tipo || '').includes('fijo');
    const regularizacion = Number(profile.ajuste_vacaciones_dias || 0);

    const startOfYearISO = window.isoDate(startOfYear);
    const hoyISO = window.isoDate(hoy);
    
    // IMPORTANTE: Usamos los eventos globales cargados
    const eventos = window.eventosActivos || [];
    const baseIndex = window._lastBaseIndex;

    const historialReal = window.generarHistorialDesdeResolver ? 
        window.generarHistorialDesdeResolver(empleadoId, startOfYearISO, hoyISO, eventos, baseIndex) : [];

    const vacacionesUsadas = historialReal.filter(h => h.incidencia === 'VAC').length;
    const descansosReales = historialReal.filter(h => h.turno === 'D').length;
    const descansosEsperados = Math.floor((diasTotales / 7) * 2);

    // Si es fijo 44, si no proporcional.
    const derechoAnual = Number(profile.vacaciones_anuales || 44);
    const generadas = esFijo ? derechoAnual : Math.round((derechoAnual * diasEnAnio) / 365);

    return {
        vacaciones: {
            derechoAnual: derechoAnual,
            generadas,
            usadas: vacacionesUsadas,
            saldo: (esFijo ? derechoAnual : generadas) + regularizacion - vacacionesUsadas
        },
        descansos: {
            esperados: descansosEsperados,
            reales: descansosReales,
            diferencia: descansosReales - descansosEsperados
        },
        meta: {
            diasEnAnio,
            diasTotales,
            esFijo,
            regularizacion
        }
    };
};

window.generarHistorialDesdeResolver = (empleadoId, fechaInicio, fechaFin, explicitEvents, explicitIndex) => {
    if (!window.resolveEmployeeDay) return [];
    
    const resolveId = window.resolveId || window.normalizeId || ((raw) => String(raw || '').trim());
    const profile = (window.empleadosGlobales || []).find(e => window.normalizeId(e.id) === window.normalizeId(empleadoId) || window.normalizeId(e.nombre) === window.normalizeId(empleadoId));
    const eventos = explicitEvents || window.eventosActivos || [];
    const baseIndex = explicitIndex || window._lastBaseIndex;

    const dates = [];
    let curr = new Date(fechaInicio + 'T12:00:00');
    const end = new Date(fechaFin + 'T12:00:00');
    while (curr <= end) {
        dates.push(window.isoDate(curr));
        curr.setDate(curr.getDate() + 1);
    }
    
    return dates.map(fecha => {
        const res = window.resolveEmployeeDay({
            empleado: profile,
            empleadoId,
            fecha,
            eventos,
            baseIndex,
            allEvents: eventos,
            resolveId: resolveId
        });
        return {
            fecha,
            turno: res.turno,
            incidencia: res.incidencia,
            cambio: res.cambio,
            real: res.turno,
            titular: res.sustituidoPor || res.empleadoId,
            turno_base: res.turnoBase
        };
    });
};

window.groupConsecutiveEvents = (events) => {
    if (!events || events.length === 0) return [];
    
    // Tipos que queremos agrupar
    const groupableTypes = ['VAC', 'BAJA', 'PERMISO', 'PERM'];
    
    // Separar los que agrupamos de los que no
    const toGroup = events.filter(e => groupableTypes.some(t => String(e.tipo || '').toUpperCase().startsWith(t)));
    const others = events.filter(e => !groupableTypes.some(t => String(e.tipo || '').toUpperCase().startsWith(t)));
    
    // Agrupar por empleado para procesar por separado
    const byEmp = {};
    toGroup.forEach(e => {
        const key = e.empleado_id || e.empleado_uuid || 'unknown';
        if (!byEmp[key]) byEmp[key] = [];
        byEmp[key].push(e);
    });
    
    const finalGroups = [];
    
    Object.values(byEmp).forEach(empEvents => {
        // Ordenar por fecha de inicio
        empEvents.sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio));
        
        let currentGroup = null;
        
        empEvents.forEach(e => {
            if (!currentGroup) {
                currentGroup = { 
                    ...e, 
                    fecha_fin: e.fecha_fin || e.fecha_inicio, 
                    ids: [e.id],
                    isGroup: false 
                };
            } else {
                const lastEnd = new Date((currentGroup.fecha_fin || currentGroup.fecha_inicio) + 'T12:00:00');
                const nextStart = new Date(e.fecha_inicio + 'T12:00:00');
                const diffDays = Math.round((nextStart - lastEnd) / (1000 * 60 * 60 * 24));
                
                // Criterios de agrupación: consecutivo, mismo tipo, mismo hotel, mismo sustituto, mismo estado
                const sameType = (currentGroup.tipo || '').split(' ')[0] === (e.tipo || '').split(' ')[0];
                const sameHotel = currentGroup.hotel_origen === e.hotel_origen;
                const sameSust = (currentGroup.empleado_destino_id || currentGroup.sustituto_id) === (e.empleado_destino_id || e.sustituto_id);
                const sameState = (currentGroup.estado || 'activo') === (e.estado || 'activo');
                
                if (diffDays === 1 && sameType && sameHotel && sameSust && sameState) {
                    currentGroup.fecha_fin = e.fecha_fin || e.fecha_inicio;
                    currentGroup.ids.push(e.id);
                    currentGroup.isGroup = true;
                } else {
                    finalGroups.push(currentGroup);
                    currentGroup = { 
                        ...e, 
                        fecha_fin: e.fecha_fin || e.fecha_inicio, 
                        ids: [e.id],
                        isGroup: false 
                    };
                }
            }
        });
        if (currentGroup) finalGroups.push(currentGroup);
    });
    
    return [...finalGroups, ...others];
};

window.buildEmployeeProfileModel = (empleadoId, fechaReferencia) => {
    const DEFAULT_CONDICIONES = {
        vacaciones: { derechoAnual: 44, generadas: 0, usadas: 0, regularizacion: 0, saldo: 0 },
        descansos: { esperados: 0, reales: 0, diferencia: 0 },
        meta: { regularizacion: 0 }
    };

    const profile = (window.empleadosGlobales || []).find(e => window.normalizeId(e.id) === window.normalizeId(empleadoId) || window.normalizeId(e.nombre) === window.normalizeId(empleadoId));
    if (!profile) return null;

    const refISO = String(fechaReferencia || window.isoDate(new Date()) || '').slice(0, 10);
    const mode = 'month';
    const eventos = window.eventosActivos || [];
    let baseIndex = null;
    let profileBaseRowsFlat = [];

    const emp = {
        id: profile.id,
        nombre: profile.nombre,
        hotel: profile.hotel_id || 'Sin hotel',
        puesto: profile.puesto || 'Personal',
        tipo: profile.tipo || 'Fijo',
        estado: profile.estado || 'Activo',
        fechaAlta: profile.fecha_alta,
        fechaBaja: profile.fecha_baja,
        telefono: profile.telefono,
        email: profile.email,
        notas: profile.notas,
        activo: profile.activo,
        id_interno: profile.id_interno,
        vacaciones_anuales: profile.vacaciones_anuales || 44,
        ajuste_vacaciones_dias: profile.ajuste_vacaciones_dias || 0
    };

    // INTENTO DE RECUPERAR TURNOS BASE DESDE ÃƒÃ…¡LTIMA CONSULTA GLOBAL (Aislamiento)
    let excelSource = window._adminExcelEditableRows || window._adminExcelBaseOriginalRows || null;
    let fallbackRaw = window._lastRawTurnosBase || [];
    
    if (!excelSource && fallbackRaw.length > 0) {
        const bRows = [];
        fallbackRaw.forEach(r => {
            if (window.normalizeId(r.empleado_id) === window.normalizeId(emp.id)) {
                bRows.push({ empleadoId: r.empleado_id, fecha: r.fecha, turno: r.turno });
            }
        });
        if (bRows.length > 0 && window.buildIndices) {
            const built = window.buildIndices(window.empleadosGlobales || [], [], bRows);
            baseIndex = built.baseIndex;
        }
    }

    if (excelSource) {
        try {
            const hotelRows = excelSource[emp.hotel] || [];
            const baseRowsFlat = [];
            hotelRows.forEach(sRow => {
                if (window.normalizeId(sRow.empleadoId) !== window.normalizeId(emp.id)) return;
                const fechasSemana = window.getFechasSemana ? window.getFechasSemana(sRow.weekStart) : [];
                if (Array.isArray(sRow.values)) {
                    sRow.values.forEach((turno, idx) => {
                        const fecha = fechasSemana[idx];
                        if (fecha) baseRowsFlat.push({ empleadoId: sRow.empleadoId, fecha, turno: turno || null });
                    });
                }
            });
            if (baseRowsFlat.length > 0 && window.buildIndices) {
                const built = window.buildIndices(window.empleadosGlobales || [], [], baseRowsFlat);
                baseIndex = built.baseIndex;
            }
        } catch (e) { console.warn('[FICHA BASEINDEX ERROR]', e); }
    }
    
    if (!baseIndex && window._lastBaseIndex) baseIndex = window._lastBaseIndex;

    const condicionesRaw = window.calcularCondicionesEmpleado(emp.id);
    const condiciones = condicionesRaw || DEFAULT_CONDICIONES;

    const activeEvents = eventos.filter(ev => {
        const belongs = window.eventoPerteneceAEmpleado(ev, emp.id);
        const state = window.normalizeEstado(ev.estado);
        return belongs && state !== 'anulado';
    });

    const calendario = window.employeeCalendarRange(refISO, mode).map(fecha => {
        const res = window.resolveEmployeeDay({
            empleado: profile,
            empleadoId: emp.id,
            hotel: emp.hotel,
            fecha,
            eventos,
            baseIndex,
            allEvents: eventos,
            resolveId: resolveId
        });
        
        return {
            fecha,
            diaSemana: window.employeeDateLabel(fecha, { weekday: 'short' }).replace('.', '').toUpperCase(),
            turno: res.turno,
            turnoBase: res.turnoBase,
            cambio: res.cambio,
            incidencia: res.incidencia,
            sustitucion: !!res.sustituidoPor,
            detalle: res,
            outsideMonth: mode === 'month' && fecha.slice(0, 7) !== refISO.slice(0, 7)
        };
    });

    return {
        empleado: emp,
        calendario,
        resumen30d: {
            vacaciones: condiciones.vacaciones.usadas,
            cambios: activeEvents.filter(ev => /CAMBIO|INTERCAMBIO|REFUERZO/i.test(ev.tipo || '')).length
        },
        vacaciones: condiciones.vacaciones,
        descansos: condiciones.descansos,
        meta: condiciones.meta || DEFAULT_CONDICIONES.meta,
        eventosActivos: activeEvents,
        condiciones
    };
};

window.employeeProfileBadges = (model) => {
    const emp = model.empleado;
    const typeNorm = window.employeeNorm(emp.tipo);
    const status = window.employeeStatusMeta(emp.estado);
    const badges = [{ label: status.label, cls: status.cls }];
    if (
        model.eventosActivos.some(ev =>
            /VAC/i.test(String(ev.tipo || '')) &&
            (typeof window.isTitularOfAbsence === 'function'
                ? window.isTitularOfAbsence(ev, emp.id)
                : true)
        )
    ) {
        badges.push({ label: 'Vacaciones', cls: 'vacaciones' });
    }

    if (
        model.eventosActivos.some(ev =>
            /BAJA|PERM/i.test(String(ev.tipo || '')) &&
            (typeof window.isTitularOfAbsence === 'function'
                ? window.isTitularOfAbsence(ev, emp.id)
                : true)
        )
    ) {
        badges.push({ label: 'Baja', cls: 'baja' });
    }
    if (typeNorm.includes('sust') || model.calendario.some(d => d.sustitucion)) badges.push({ label: 'Sustituto', cls: 'sustituto' });
    if (typeNorm.includes('ocas')) badges.push({ label: 'Ocasional', cls: 'ocasional' });
    if (typeNorm.includes('apoyo')) badges.push({ label: 'Apoyo', cls: 'apoyo' });
    return badges.filter((b, idx, arr) => arr.findIndex(x => x.label === b.label) === idx);
};

window.employeeFieldSizeClass = (key, type) => {
    if (type === 'textarea') return 'span-12';
    if (key === 'id') return 'span-4';
    if (key === 'nombre') return 'span-8';
    if (key === 'hotel_id') return 'span-12';
    if (key === 'puesto') return 'span-6';
    if (['categoria', 'tipo_personal', 'contrato', 'estado_empresa', 'id_interno'].includes(key)) return 'span-6';
    if (['fecha_alta', 'fecha_baja'].includes(key)) return 'span-6';
    if (['telefono', 'email'].includes(key)) return 'span-6';
    return 'span-6';
};

window.renderEmployeeProfileField = ([label, value, key, type = 'text']) => {
    const editing = Boolean(window._employeeProfileEditing);
    const rawValue = value === null || typeof value === 'undefined' ? '' : String(value);
    const sizeClass = window.employeeFieldSizeClass(key, type);
    const iconMap = {
        id: 'id', nombre: 'person', hotel_id: 'hotel', puesto: 'briefcase', categoria: 'laboral',
        tipo_personal: 'profile', contrato: 'laboral', estado_empresa: 'status', fecha_alta: 'calendar',
        fecha_baja: 'calendar', telefono: 'phone', email: 'mail', activo: 'toggle', id_interno: 'id'
    };
    const iconKey = iconMap[key];
    const iconHtml = iconKey ? `<span class="field-icon">${window.employeeIcon(iconKey)}</span>` : '';

    if (!editing || !key) {
        return `
            <div class="emp-profile-field ${sizeClass}">
                <dt>${iconHtml} ${escapeHtml(label)}</dt>
                <dd>${window.employeeFormatNumber(value)}</dd>
            </div>
        `;
    }
    const common = `data-emp-field="${escapeHtml(key)}" data-emp-type="${escapeHtml(type)}"`;
    let inputHtml = '';
    
    if (key === 'hotel_id') {
        const hotels = window._employeeLineHotels || ['Cumbria Spa&Hotel', 'Sercotel Guadiana'];
        inputHtml = `
            <select ${common}>
                <option value="">Seleccionar hotel...</option>
                ${hotels.map(h => `<option value="${escapeHtml(h)}" ${h === rawValue ? 'selected' : ''}>${escapeHtml(h)}</option>`).join('')}
            </select>
        `;
    } else if (key === 'tipo_personal') {
        const types = ['fijo', 'apoyo', 'ocasional', 'sustituto'];
        inputHtml = `
            <select ${common}>
                ${types.map(t => `<option value="${escapeHtml(t)}" ${t === rawValue ? 'selected' : ''}>${escapeHtml(t.charAt(0).toUpperCase() + t.slice(1))}</option>`).join('')}
            </select>
        `;
    } else if (key === 'estado_empresa') {
        const states = ['ACTIVO', 'BAJA'];
        inputHtml = `
            <select ${common}>
                ${states.map(s => `<option value="${escapeHtml(s)}" ${s === rawValue.toUpperCase() ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
            </select>
        `;
    } else if (type === 'boolean') {
        const normalized = window.employeeNorm(rawValue);
        inputHtml = `
            <select ${common}>
                <option value="true" ${normalized === 'si' || normalized === 'true' ? 'selected' : ''}>Si</option>
                <option value="false" ${normalized === 'no' || normalized === 'false' ? 'selected' : ''}>No</option>
            </select>
        `;
    } else if (type === 'textarea') {
        inputHtml = `<textarea ${common} rows="2">${escapeHtml(rawValue)}</textarea>`;
    } else {
        inputHtml = `<input ${common} type="${type === 'number' ? 'number' : type === 'date' ? 'date' : 'text'}" value="${escapeHtml(rawValue)}">`;
    }
    return `
        <label class="emp-profile-field editable ${sizeClass}">
            <span>${iconHtml} ${escapeHtml(label)}</span>
            ${inputHtml}
        </label>
    `;
};

window.employeeStatusMeta = (status) => {
    const s = String(status || 'Activo').toLowerCase();
    if (s.includes('baja empresa') || s.includes('inactivo')) return { label: 'Baja empresa', cls: 'baja-definitiva' };
    if (s.includes('baja laboral') || s.includes('baja medica')) return { label: 'Baja laboral', cls: 'baja' };
    if (s.includes('baja')) return { label: 'Baja', cls: 'baja' };
    if (s.includes('vaca')) return { label: 'Vacaciones', cls: 'vacaciones' };
    if (s.includes('exced')) return { label: 'Excedencia', cls: 'excedencia' };
    return { label: 'Activo', cls: 'activo' };
};

window.employeeNorm = (val) => String(val || '').toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

window.openEmployeeDayDetail = (fecha) => {
    console.log("Detalle de día:", fecha);
    // Podríamos abrir un mini-modal con los detalles técnicos del turno resuelto
};

window.renderEmployeeProfileCalendar = (model) => {
    const days = model.calendario || [];
    const weekdays = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
    
    return `
        <div class="emp-calendar-shell" style="background:var(--bg3); border-radius:18px; padding:15px; border:1px solid var(--border);">
            <div class="emp-calendar-week-head" style="display:grid; grid-template-columns:repeat(7, 1fr); text-align:center; margin-bottom:10px; font-size:0.65rem; font-weight:800; color:var(--text-dim);">
                ${weekdays.map(w => `<span>${w}</span>`).join('')}
            </div>
            <div class="emp-calendar-grid month" style="display:grid; grid-template-columns:repeat(7, 1fr); gap:4px;">
                ${days.map(day => {
                    const label = window.employeeShiftLabel(day).replace('&mdash;', '-').replace('PENDIENTE DE ASIGNAR', '-').replace('Descanso', 'D');
                    const shiftMeta = window.employeeProfileShiftCodeMeta ? window.employeeProfileShiftCodeMeta(label) : null;
                    const isPartido = shiftMeta?.code === 'TP' || /t\/p|partido/i.test(label);
                    const labelShort = isPartido ? 'TP' : (label.length > 2 ? label.charAt(0) : label);
                    const isToday = day.fecha === window.isoDate(new Date());
                    
                    let statusClass = '';
                    if (day.incidencia) {
                        const incStr = typeof day.incidencia === 'string' ? day.incidencia : (day.incidencia.tipo || '');
                        const type = window.normalizeTipo(incStr);
                        if (type === 'VAC') statusClass = 'vac';
                        else if (type === 'BAJA' || type === 'IT') statusClass = 'baja';
                        else statusClass = 'event';
                    } else if (isPartido) {
                        statusClass = 'tp';
                    } else if (label === 'D' || label === 'Descanso') {
                        statusClass = 'descanso';
                    } else if (['M','T','N'].includes(labelShort.toUpperCase())) {
                        statusClass = labelShort.toLowerCase();
                    }

                    const cls = [
                        'emp-cal-cell',
                        day.outsideMonth ? 'outside' : '',
                        isToday ? 'today' : '',
                        statusClass ? 'st-' + statusClass : '',
                        day.cambio ? 'has-change' : '',
                        day.sustitucion ? 'is-sust' : ''
                    ].filter(Boolean).join(' ');

                    return `
                        <div class="${cls}" onclick="window.openEmployeeDayDetail('${day.fecha}')" title="${day.fecha}: ${label}" style="aspect-ratio:1/1; display:flex; flex-direction:column; align-items:center; justify-content:center; border-radius:8px; cursor:pointer; position:relative; font-size:0.75rem; border:1px solid transparent;">
                            <span class="day-num" style="font-size:0.6rem; opacity:0.5; position:absolute; top:2px; right:4px;">${day.fecha.split('-')[2]}</span>
                            <span class="shift-tag" style="font-weight:900;">${labelShort}</span>
                            ${day.icon ? `<span style="position:absolute; bottom:2px; left:2px; font-size:0.6rem;">${day.icon}</span>` : ''}
                        </div>
                    `;
                }).join('')}
            </div>
        </div>
    `;
};

window.toggleEmployeeSupportFields = (type) => {
    const reduced = ['apoyo', 'ocasional'].includes(String(type || '').toLowerCase());
    document.querySelectorAll('[data-balance-field]').forEach(el => { el.hidden = reduced; });
    const note = document.getElementById('supportReducedNotice');
    if (note) note.hidden = !reduced;
};
window.renderEmployeeProfileEditForm = (emp, model) => {
    const currentEstado = emp.estado_empresa || emp.estado || (emp.activo === false ? 'Baja' : 'Activo');
    const currentTipo = emp.tipo_personal || emp.contrato || emp.tipo || 'fijo';
    const currentHotel = emp.hotel_id || emp.hotel || '';
    const assignedHotelsRaw = Array.isArray(emp.hoteles_asignados) ? emp.hoteles_asignados : (typeof emp.hoteles_asignados === 'string' ? emp.hoteles_asignados.split(/[,;|]/).map(h => h.trim()).filter(Boolean) : []);
    const assignedHotels = new Set(assignedHotelsRaw.length ? assignedHotelsRaw : (currentHotel ? [currentHotel] : []));
    const isReducedSupport = ['apoyo', 'ocasional'].includes(String(currentTipo).toLowerCase());
    const currentRole = window.employeeConfiguredRole ? window.employeeConfiguredRole(emp) : (emp.rol_operativo || emp.rol || 'titular');
    return `
        <section class="emp-card glass emp-edit-card" style="padding:20px; border-radius:18px; border:1px solid var(--border);">
            <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:16px; margin-bottom:16px;">
                <div>
                    <h3 style="margin:0; font-size:0.95rem; font-weight:900; color:var(--text);">Datos de ficha</h3>
                    <div style="margin-top:4px; font-size:0.74rem; color:var(--text-dim); font-weight:700;">El identificador interno queda bloqueado para preservar la integridad del cuadrante.</div>
                </div>
                <span class="emp-id-lock"><i class="fas fa-lock"></i> ${escapeHtml(emp.id_interno || emp.id || 'Sin ID')}</span>
            </div>
            <form class="emp-edit-form" onsubmit="window.saveEmployeeProfileInline(event)">
                <label><span>ID interno</span><input type="text" value="${escapeHtml(emp.id_interno || '')}" disabled><small>No editable</small></label>
                <label><span>ID t&eacute;cnico</span><input type="text" value="${escapeHtml(emp.id || '')}" disabled><small>Clave de sistema</small></label>
                <label><span>Nombre</span><input id="edit-emp-nombre" type="text" value="${escapeHtml(emp.nombre || '')}"></label>
                <label><span>Puesto</span><input id="edit-emp-puesto" type="text" value="${escapeHtml(emp.puesto || emp.categoria || '')}"></label>
                <label><span>Hotel principal</span><select id="edit-emp-hotel">
                    <option value="">Seleccionar</option>
                    <option value="Cumbria Spa&Hotel" ${currentHotel === 'Cumbria Spa&Hotel' ? 'selected' : ''}>Cumbria Spa&Hotel</option>
                    <option value="Sercotel Guadiana" ${currentHotel === 'Sercotel Guadiana' ? 'selected' : ''}>Sercotel Guadiana</option>
                </select></label>
                <label><span>Tipo</span><select id="edit-emp-tipo" onchange="window.toggleEmployeeSupportFields?.(this.value)">
                    ${['fijo', 'apoyo', 'ocasional', 'sustituto'].map(tipo => `<option value="${tipo}" ${String(currentTipo).toLowerCase() === tipo ? 'selected' : ''}>${tipo.charAt(0).toUpperCase() + tipo.slice(1)}</option>`).join('')}
                </select></label>
                <label class="emp-role-field"><span>Rol</span><select id="edit-emp-rol">
                    ${window.employeeRoleOptionsHTML(currentRole)}
                </select><small>Funci&oacute;n base para el control operativo.</small></label>
                <fieldset class="emp-hotel-assignment span-2">
                    <legend>Hoteles asignados</legend>
                    <label><input type="checkbox" name="edit-emp-hoteles" value="Cumbria Spa&Hotel" ${assignedHotels.has('Cumbria Spa&Hotel') ? 'checked' : ''}> <span>Cumbria Spa&Hotel</span></label>
                    <label><input type="checkbox" name="edit-emp-hoteles" value="Sercotel Guadiana" ${assignedHotels.has('Sercotel Guadiana') ? 'checked' : ''}> <span>Sercotel Guadiana</span></label>
                    <small>Marca ambos si el empleado trabaja en los dos hoteles.</small>
                </fieldset>
                <label><span>Estado laboral</span><select id="edit-emp-estado">
                    ${['Activo', 'Baja', 'Excedencia'].map(estado => `<option value="${estado}" ${currentEstado === estado ? 'selected' : ''}>${estado}</option>`).join('')}
                </select></label>
                <label><span>Email</span><input id="edit-emp-email" type="email" value="${escapeHtml(emp.email || '')}"></label>
                <label><span>Tel&eacute;fono</span><input id="edit-emp-telefono" type="text" value="${escapeHtml(emp.telefono || '')}"></label>
                <div id="supportReducedNotice" class="emp-support-note span-2" ${isReducedSupport ? '' : 'hidden'}>Personal de apoyo/ocasional: ficha reducida. No computa vacaciones ni descansos pendientes.</div>
                <label data-balance-field ${isReducedSupport ? 'hidden' : ''}><span>Vacaciones/a&ntilde;o</span><input id="edit-emp-vac-anuales" type="number" min="0" step="1" value="${escapeHtml(emp.vacaciones_anuales || model?.vacaciones?.derechoAnual || 44)}"></label>
                <label data-balance-field ${isReducedSupport ? 'hidden' : ''}><span>Ajuste vacaciones</span><input id="edit-emp-vac-ajuste" type="number" step="1" value="${escapeHtml(emp.ajuste_vacaciones_dias || 0)}"></label>
                <label data-balance-field ${isReducedSupport ? 'hidden' : ''}><span>Ajuste descansos</span><input type="number" step="1" value="${escapeHtml(emp.ajuste_descansos_dias || 0)}" readonly><small>Se regula desde Resumen con motivo obligatorio.</small></label>
                <label class="span-2"><span>Observaciones</span><textarea id="edit-emp-observaciones" rows="3">${escapeHtml(emp.observaciones || emp.notas || '')}</textarea></label>
                <div class="emp-edit-actions span-2">
                    <span id="empProfileSaveStatus">El ID no se modifica en este formulario.</span>
                    <button type="submit" class="emp-save-btn">Guardar cambios</button>
                </div>
            </form>
        </section>
    `;
};
window.renderEmployeeProfile = () => {
    const drawer = $('#empDrawer');
    const body = $('#drawerBody');
    const drawerHeader = drawer?.querySelector('.drawer-header');
    if (!drawer || !body) return;

    const currentTab = window._employeeProfileTab || 'overview';
    const refISO = window._employeeProfileDate || window.isoDate(new Date());
    const model = window.buildEmployeeProfileModel(window._employeeProfileId, refISO);
    
    if (!model) {
        body.innerHTML = '<div style="padding:4rem; text-align:center; opacity:0.5;">Empleado no encontrado.</div>';
        return;
    }
    
    drawer.classList.add('open');
    const emp = model.emp;
    const refDate = new Date(`${refISO}T12:00:00`);
    const titlePeriod = refDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

    // 1. CABECERA PREMIUM
    const headerHTML = `
        <div class="emp-premium-header">
            <div class="emp-header-info">
                <div class="emp-avatar" style="background:var(--accent); color:white; width:60px; height:60px; border-radius:18px; display:flex; align-items:center; justify-content:center; font-size:1.5rem; font-weight:800; box-shadow:0 8px 16px rgba(0,0,0,0.1);">
                    ${emp.nombre.charAt(0)}
                </div>
                <div class="emp-title-block">
                    <h2 style="margin:0; font-size:1.4rem; font-weight:800; color:var(--text);">${escapeHtml(emp.nombre)} <span style="font-size:0.8rem; opacity:0.5; font-weight:400; margin-left:8px;">${emp.id_interno || emp.id}</span></h2>
                    <div class="emp-subtitle" style="display:flex; align-items:center; gap:8px; font-size:0.8rem; color:var(--text-dim); margin-top:4px;">
                        <span>${emp.puesto || 'Recepcionista'}</span>
                        <i class="fas fa-circle" style="font-size:4px; opacity:0.3;"></i> 
                        <span>${emp.hotel || 'Hotel no definido'}</span>
                        <i class="fas fa-circle" style="font-size:4px; opacity:0.3;"></i> 
                        <span class="status-pill ${window.employeeStatusMeta(emp.estado).cls}">${window.employeeStatusMeta(emp.estado).label}</span>
                    </div>
                </div>
            </div>
            <div class="emp-header-actions">
                <button class="btn-premium" onclick="window.setEmployeeProfileTab('config')" style="background:var(--accent); color:white; border:none; padding:10px 20px; border-radius:12px; font-weight:700; cursor:pointer; font-size:0.8rem;">
                    <i class="fas fa-user-edit" style="margin-right:6px;"></i> Editar ficha
                </button>
            </div>
        </div>
    `;

    const tabsNav = `
        <div class="emp-tabs-nav" style="display:flex; gap:20px; border-bottom:1px solid var(--border); margin-bottom:24px; padding-bottom:2px;">
            <button class="emp-tab-btn ${currentTab === 'overview' ? 'active' : ''}" onclick="window.setEmployeeProfileTab('overview')" style="background:none; border:none; padding:10px 5px; color:var(--text-dim); font-weight:700; cursor:pointer; font-size:0.85rem; position:relative;">Vista General</button>
            <button class="emp-tab-btn ${currentTab === 'planning' ? 'active' : ''}" onclick="window.setEmployeeProfileTab('planning')" style="background:none; border:none; padding:10px 5px; color:var(--text-dim); font-weight:700; cursor:pointer; font-size:0.85rem; position:relative;">Planificaci&oacute;n</button>
            <button class="emp-tab-btn ${currentTab === 'config' ? 'active' : ''}" onclick="window.setEmployeeProfileTab('config')" style="background:none; border:none; padding:10px 5px; color:var(--text-dim); font-weight:700; cursor:pointer; font-size:0.85rem; position:relative;">Datos y Config</button>
            <button class="emp-tab-btn ${currentTab === 'history' ? 'active' : ''}" onclick="window.setEmployeeProfileTab('history')" style="background:none; border:none; padding:10px 5px; color:var(--text-dim); font-weight:700; cursor:pointer; font-size:0.85rem; position:relative;">Historial</button>
            <button class="emp-tab-btn ${currentTab === 'vacations' ? 'active' : ''}" onclick="window.setEmployeeProfileTab('vacations')" style="background:none; border:none; padding:10px 5px; color:var(--text-dim); font-weight:700; cursor:pointer; font-size:0.85rem; position:relative;">Control Vacaciones</button>
        </div>
    `;

    if (drawerHeader) {
        drawerHeader.innerHTML = `
            <div class="emp-drawer-topbar" style="display:flex; align-items:center; justify-content:space-between; gap:16px; padding:22px 34px 16px;">
                <h3 id="drawerTitle" style="margin:0; font-size:0.98rem; font-weight:800; color:var(--text);">Detalle Empleado</h3>
                <button class="btn-close-drawer" onclick="window.closeEmpDrawer()" aria-label="Cerrar" style="margin-left:auto;">&times;</button>
            </div>
            ${tabsNav}
        `;
    }

    // 2. RESUMEN KPI (SIEMPRE VISIBLE)
    const kpiHTML = `
        <div class="emp-kpi-grid" style="display:grid; grid-template-columns:repeat(6, 1fr); gap:12px; margin-bottom:24px;">
            <div class="emp-kpi-card glass" style="padding:15px; border-radius:18px; border:1px solid var(--border);">
                <label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">Estado Hoy</label>
                <strong style="font-size:1rem; color:var(--text);">${model.hoy ? window.employeeShiftLabel(model.hoy) : '-'}</strong>
            </div>
            <div class="emp-kpi-card glass" style="padding:15px; border-radius:18px; border:1px solid var(--border);">
                <label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">Hotel Actual</label>
                <strong style="font-size:1rem; color:var(--text);">${model.hotelActual || emp.hotel || '-'}</strong>
            </div>
            <div class="emp-kpi-card glass" style="padding:15px; border-radius:18px; border:1px solid var(--border);">
                <label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">${model.vacaciones.neto < 0 ? 'Exceso Planificado' : 'Saldo Pendiente'}</label>
                <strong style="font-size:1rem; color:${model.vacaciones.neto < 0 ? '#ef4444' : '#10b981'};">${Math.abs(model.vacaciones.neto)} d&iacute;as</strong>
            </div>
            <div class="emp-kpi-card glass" style="padding:15px; border-radius:18px; border:1px solid var(--border);">
                <label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">Vacas. Usadas</label>
                <strong style="font-size:1rem; color:var(--text);">${model.vacaciones.usadas} / ${model.vacaciones.derechoAnual}</strong>
            </div>
            <div class="emp-kpi-card glass" style="padding:15px; border-radius:18px; border:1px solid var(--border);">
                <label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">Vacaciones futuras</label>
                <strong style="font-size:1rem; color:var(--text);">${model.vacaciones.previstas}</strong>
            </div>
            <div class="emp-kpi-card glass" style="padding:15px; border-radius:18px; border:1px solid var(--border);">
                <label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">Ajustes Saldo</label>
                <strong style="font-size:1rem; color:var(--text);">${model.vacaciones.saldo > 0 ? '+' : ''}${model.vacaciones.saldo}</strong>
            </div>
        </div>
    `;

    let tabContent = '';
    const today = window.isoDate(new Date());

    if (currentTab === 'overview') {
        tabContent = `
            <div style="display:grid; gap:20px;">
                <section class="emp-card glass" style="padding:24px; border-radius:24px; border:1px solid var(--border);">
                    <h3 style="margin-top:0; font-size:0.95rem; font-weight:800; color:var(--text); margin-bottom:18px;">Situaci&oacute;n Operativa</h3>
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:12px;">
                        <div class="emp-ficha-field"><label>Ausencias registradas</label><div class="emp-ficha-field-value">${model.resumenGlobal.ausencias}</div></div>
                        <div class="emp-ficha-field"><label>Bajas</label><div class="emp-ficha-field-value">${model.resumenGlobal.bajas}</div></div>
                        <div class="emp-ficha-field"><label>Cambios de turno</label><div class="emp-ficha-field-value">${model.resumenGlobal.cambios}</div></div>
                        <div class="emp-ficha-field"><label>Descansos semanales pendientes</label><div class="emp-ficha-field-value">${model.resumenGlobal.descansoPendiente}</div></div>
                        <div class="emp-ficha-field"><label>Descansos acumulados</label><div class="emp-ficha-field-value">${model.resumenGlobal.descansosReales} / ${model.resumenGlobal.descansosEsperados}</div></div>
                        <div class="emp-ficha-field"><label>Pr&oacute;ximos eventos</label><div class="emp-ficha-field-value">${model.resumenGlobal.proximosEventos}</div></div>
                    </div>
                </section>
                <div class="emp-grid" style="display:grid; grid-template-columns: 1fr 1fr; gap:20px;">
                    <section class="emp-card glass" style="padding:24px; border-radius:24px; border:1px solid var(--border);">
                        <h3 style="margin-top:0; font-size:0.95rem; font-weight:800; color:var(--text); margin-bottom:18px;">Lectura Global</h3>
                        <div style="display:grid; gap:12px;">
                            ${window.renderEmployeeProfileField(['Estado operativo hoy', model.hoy ? window.employeeShiftLabel(model.hoy) : 'No definido'])}
                            ${window.renderEmployeeProfileField(['Hotel operativo actual', model.hotelActual || emp.hotel])}
                            ${window.renderEmployeeProfileField([model.vacaciones.neto < 0 ? 'Exceso planificado' : 'Saldo vacacional neto', `${Math.abs(model.vacaciones.neto)} d&iacute;as`])}
                            ${window.renderEmployeeProfileField(['Futuras / Pendientes', `${model.vacaciones.previstas} d&iacute;as`])}
                        </div>
                    </section>
                    <section class="emp-card glass" style="padding:24px; border-radius:24px; border:1px solid var(--border);">
                        <h3 style="margin-top:0; font-size:0.95rem; font-weight:800; color:var(--text); margin-bottom:18px;">Detalle Contractual</h3>
                        <div style="display:grid; gap:12px;">
                            ${window.renderEmployeeProfileField(['Categor&iacute;a', emp.puesto])}
                            ${window.renderEmployeeProfileField(['Tipo de Contrato', emp.tipo])}
                            ${window.renderEmployeeProfileField(['Centro de Trabajo', emp.hotel])}
                        </div>
                    </section>
                </div>
                <div class="emp-grid" style="display:grid; grid-template-columns: 1fr 1fr; gap:20px;">
                    <section class="emp-card glass" style="padding:24px; border-radius:24px; border:1px solid var(--border);">
                        <h3 style="margin-top:0; font-size:0.95rem; font-weight:800; color:var(--text); margin-bottom:18px;">Informaci&oacute;n Personal</h3>
                        <div style="display:grid; gap:12px;">
                            ${window.renderEmployeeProfileField(['Email Corporativo', emp.email])}
                            ${window.renderEmployeeProfileField(['Tel&eacute;fono de Contacto', emp.telefono])}
                            ${window.renderEmployeeProfileField(['Fecha de Alta', window.fmtDateLegacy(emp.fechaAlta)])}
                        </div>
                    </section>
                    <section class="emp-card glass" style="padding:24px; border-radius:24px; border:1px solid var(--border);">
                        <h3 style="margin-top:0; font-size:0.95rem; font-weight:800; color:var(--text); margin-bottom:18px;">Descanso y Balance</h3>
                        <div style="display:grid; gap:12px;">
                            ${window.renderEmployeeProfileField(['Objetivo descanso semanal', '2 d&iacute;as / semana'])}
                            ${window.renderEmployeeProfileField(['Diferencia acumulada', `${model.descansos.diferencia > 0 ? '+' : ''}${model.descansos.diferencia || 0}`])}
                            ${window.renderEmployeeProfileField(['Ajuste manual de saldo', `${model.vacaciones.saldo > 0 ? '+' : ''}${model.vacaciones.saldo}`])}
                        </div>
                    </section>
                </div>
            </div>
        `;
    } else if (currentTab === 'planning') {
        const rawProximos = model.eventosActivos.filter(ev => (ev.fecha_fin || ev.fecha_inicio) >= today);
        const proximos = window.groupConsecutiveEvents(rawProximos).sort((a,b) => a.fecha_inicio.localeCompare(b.fecha_inicio));
        
        tabContent = `
            <div class="emp-grid" style="display:grid; grid-template-columns: 1fr 400px; gap:24px; align-items:start;">
                <section class="emp-card glass" style="padding:20px; border-radius:24px; border:1px solid var(--border);">
                    <h3 style="margin-top:0; font-size:0.95rem; font-weight:800; color:var(--text); margin-bottom:18px;">Pr&oacute;ximos Eventos y Planificaci&oacute;n</h3>
                    <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(180px, 1fr)); gap:12px;">
                        ${proximos.length > 0 ? proximos.slice(0, 12).map(ev => {
                            const isVac = ev.tipo.includes('VAC');
                            const isBaja = ev.tipo.includes('BAJA') || ev.tipo.includes('IT');
                            const accent = isVac ? '#2563eb' : (isBaja ? '#ef4444' : '#f59e0b');
                            const days = Math.round((new Date((ev.fecha_fin || ev.fecha_inicio) + 'T12:00:00') - new Date(ev.fecha_inicio + 'T12:00:00')) / 86400000) + 1;
                            
                            return `
                                <div style="padding:14px; background:white; border-radius:18px; border:1px solid var(--border); border-top:4px solid ${accent}; box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
                                    <div style="font-weight:900; font-size:0.7rem; color:${accent}; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:4px;">${ev.tipo} ${ev.isGroup ? '(Agrupado)' : ''}</div>
                                    <div style="font-weight:800; font-size:0.9rem; color:var(--text); margin-bottom:4px;">${window.fmtDateLegacy(ev.fecha_inicio)}${ev.fecha_fin && ev.fecha_fin !== ev.fecha_inicio ? ` — ${window.fmtDateLegacy(ev.fecha_fin)}` : ''}</div>
                                    <div style="font-size:0.7rem; color:var(--text-dim); font-weight:700;">${days} D&Iacute;A${days > 1 ? 'S' : ''} NATURALES</div>
                                    <div style="margin-top:8px; font-size:0.7rem; font-style:italic; color:var(--text-dim); border-top:1px solid #f1f5f9; padding-top:8px;">${ev.observaciones || 'Sin detalles'}</div>
                                </div>
                            `;
                        }).join('') : '<div style="grid-column:1/-1; padding:60px; text-align:center; opacity:0.4; font-size:0.8rem;">No hay eventos planificados.</div>'}
                    </div>
                </section>
                <div style="display:flex; flex-direction:column; gap:24px;">
                    <section class="emp-card glass" style="padding:20px; border-radius:24px; border:1px solid var(--border);">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;">
                            <h3 style="margin:0; font-size:0.95rem; font-weight:800;">Navegaci&oacute;n</h3>
                            <div style="display:flex; gap:5px;">
                                <button onclick="window.moveEmployeeProfilePeriod(-1)" class="btn-premium" style="padding:6px 10px;"><i class="fas fa-chevron-left"></i></button>
                                <button onclick="window.moveEmployeeProfilePeriod(1)" class="btn-premium" style="padding:6px 10px;"><i class="fas fa-chevron-right"></i></button>
                            </div>
                        </div>
                        <div style="text-align:center; margin-bottom:15px; font-weight:800; color:var(--accent); text-transform:capitalize;">${titlePeriod}</div>
                        ${window.renderEmployeeProfileCalendar(model)}
                    </section>
                </div>
            </div>
        `;
    } else if (currentTab === 'handover') {
        const activeCandidates = (window.empleadosGlobales || [])
            .filter(candidate => String(candidate.id || '') !== String(emp.id || '') && candidate.activo !== false)
            .sort((a, b) => String(a.nombre || a.id || '').localeCompare(String(b.nombre || b.id || '')));
        const candidateOptions = activeCandidates
            .map(candidate => `<option value="${escapeHtml(candidate.id)}">${escapeHtml(candidate.nombre || candidate.id)}${candidate.id_interno ? ` [${escapeHtml(candidate.id_interno)}]` : ''}</option>`)
            .join('');
        const todayValue = window.isoDate ? window.isoDate(new Date()) : new Date().toISOString().slice(0, 10);
        tabContent = `<section class="emp-card glass emp-year-card" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><div class="emp-year-header"><div><h3 style="margin:0 0 6px; font-size:0.9rem; font-weight:800;">Relevo de titular fijo</h3><div class="emp-year-subtitle">Cambia la titularidad desde una fecha. El hist&oacute;rico anterior del saliente no se modifica.</div></div></div><form class="emp-edit-form" onsubmit="window.previewEmployeeHandover(event)" style="margin-top:16px;"><label><span>Trabajador saliente</span><input type="text" value="${escapeHtml(emp.nombre || emp.id)}" readonly><small>Se marcar&aacute; baja empresa desde el d&iacute;a anterior.</small></label><label><span>Nuevo titular fijo</span><select id="emp-handover-target" required><option value="">Seleccionar trabajador</option>${candidateOptions}</select><small>Recibir&aacute; posici&oacute;n, hotel y turnos futuros.</small></label><label><span>Fecha efectiva</span><input id="emp-handover-date" type="date" value="${todayValue}" required><small>Desde este d&iacute;a se mueven los turnos al nuevo titular.</small></label><label><span>Hotel</span><input id="emp-handover-hotel" type="text" value="${escapeHtml(emp.hotel_id || emp.hotel || '')}" readonly><small>Se aplica a la l&iacute;nea de este hotel.</small></label><label class="span-2"><span>Motivo obligatorio</span><textarea id="emp-handover-reason" rows="3" maxlength="280" required placeholder="Ej. Baja empresa y relevo definitivo de plantilla fija..."></textarea></label><label class="span-2" style="display:flex; align-items:center; gap:10px; flex-direction:row;"><input id="emp-handover-overwrite" type="checkbox" style="width:auto;"><span style="font-weight:800;">Permitir sobrescribir turnos futuros que ya tenga el nuevo titular</span></label><div class="emp-edit-actions span-2"><span id="empHandoverStatus">Primero revisa el impacto antes de aplicar.</span><button type="submit" class="emp-save-btn"><i class="fas fa-magnifying-glass"></i> Revisar impacto</button><button type="button" class="emp-save-btn" onclick="window.applyEmployeeHandover(event)" style="background:#dc2626;"><i class="fas fa-user-check"></i> Aplicar relevo</button></div></form><div id="empHandoverPreview" style="margin-top:18px;"></div></section>`;
    } else if (currentTab === 'handover') {
        const activeCandidates = (window.empleadosGlobales || [])
            .filter(candidate => String(candidate.id || '') !== String(emp.id || '') && candidate.activo !== false)
            .sort((a, b) => String(a.nombre || a.id || '').localeCompare(String(b.nombre || b.id || '')));
        const candidateOptions = activeCandidates
            .map(candidate => `<option value="${escapeHtml(candidate.id)}">${escapeHtml(candidate.nombre || candidate.id)}${candidate.id_interno ? ` [${escapeHtml(candidate.id_interno)}]` : ''}</option>`)
            .join('');
        const todayValue = window.isoDate ? window.isoDate(new Date()) : new Date().toISOString().slice(0, 10);
        tabContent = `<section class="emp-card glass emp-year-card" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><div class="emp-year-header"><div><h3 style="margin:0 0 6px; font-size:0.9rem; font-weight:800;">Relevo de titular fijo</h3><div class="emp-year-subtitle">Cambia la titularidad desde una fecha. El hist&oacute;rico anterior del saliente no se modifica.</div></div></div><form class="emp-edit-form" onsubmit="window.previewEmployeeHandover(event)" style="margin-top:16px;"><label><span>Trabajador saliente</span><input type="text" value="${escapeHtml(emp.nombre || emp.id)}" readonly><small>Se marcar&aacute; baja empresa desde el d&iacute;a anterior.</small></label><label><span>Nuevo titular fijo</span><select id="emp-handover-target" required><option value="">Seleccionar trabajador</option>${candidateOptions}</select><small>Recibir&aacute; posici&oacute;n, hotel y turnos futuros.</small></label><label><span>Fecha efectiva</span><input id="emp-handover-date" type="date" value="${todayValue}" required><small>Desde este d&iacute;a se mueven los turnos al nuevo titular.</small></label><label><span>Hotel</span><input id="emp-handover-hotel" type="text" value="${escapeHtml(emp.hotel_id || emp.hotel || '')}" readonly><small>Se aplica a la l&iacute;nea de este hotel.</small></label><label class="span-2"><span>Motivo obligatorio</span><textarea id="emp-handover-reason" rows="3" maxlength="280" required placeholder="Ej. Baja empresa y relevo definitivo de plantilla fija..."></textarea></label><label class="span-2" style="display:flex; align-items:center; gap:10px; flex-direction:row;"><input id="emp-handover-overwrite" type="checkbox" style="width:auto;"><span style="font-weight:800;">Permitir sobrescribir turnos futuros que ya tenga el nuevo titular</span></label><div class="emp-edit-actions span-2"><span id="empHandoverStatus">Primero revisa el impacto antes de aplicar.</span><button type="submit" class="emp-save-btn"><i class="fas fa-magnifying-glass"></i> Revisar impacto</button><button type="button" class="emp-save-btn" onclick="window.applyEmployeeHandover(event)" style="background:#dc2626;"><i class="fas fa-user-check"></i> Aplicar relevo</button></div></form><div id="empHandoverPreview" style="margin-top:18px;"></div></section>`;
    } else if (currentTab === 'history') {
        const historySummaryEvents = (model.yearGroupedEvents || model.groupedEvents || []);
        const historyFilter = window._employeeProfileHistoryFilter || 'all';
        const historyCategory = (ev) => {
            const tipo = String(ev.tipo || '').toUpperCase();
            if (/VAC|BAJA|IT|PERM/.test(tipo)) return 'absences';
            if (/CAMBIO|INTERCAMBIO/.test(tipo)) return 'changes';
            if (/SUSTITUCION|COBERTURA/.test(tipo)) return 'substitutions';
            if (/REFUERZO/.test(tipo)) return 'reinforcements';
            return 'others';
        };
        const historyYearStart = `${selectedYear}-01-01`;
        const historyYearEnd = `${selectedYear}-12-31`;
        const countHistoryDays = (ev) => {
            const start = String(ev.fecha_inicio || '').slice(0, 10);
            const end = String(ev.fecha_fin || start || '').slice(0, 10);
            const clippedStart = start < historyYearStart ? historyYearStart : start;
            const clippedEnd = end > historyYearEnd ? historyYearEnd : end;
            if (!clippedStart || !clippedEnd || clippedEnd < clippedStart) return 0;
            return Math.max(1, Math.round((new Date(`${clippedEnd}T12:00:00`) - new Date(`${clippedStart}T12:00:00`)) / 86400000) + 1);
        };
        const historyTotals = historySummaryEvents.reduce((acc, ev) => {
            const days = countHistoryDays(ev);
            const category = historyCategory(ev);
            acc.total += days;
            acc[category] += days;
            return acc;
        }, { total: 0, absences: 0, changes: 0, substitutions: 0, reinforcements: 0, others: 0 });
        const historySummaryHTML = `<div class="emp-leave-summary" style="margin-bottom:14px;"><span><strong>${historyTotals.total}</strong> dias</span><span><strong>${historyTotals.absences}</strong> dias bajas/permisos</span><span><strong>${historyTotals.changes}</strong> dias cambios</span><span><strong>${historyTotals.substitutions}</strong> dias sustituciones</span><span><strong>${historyTotals.reinforcements}</strong> dias refuerzos</span>${historyTotals.others ? `<span><strong>${historyTotals.others}</strong> dias otros</span>` : ''}</div>`;
        const pasados = (model.groupedEvents || []).filter(ev => (ev.fecha_fin || ev.fecha_inicio) < today).sort((a,b) => b.fecha_inicio.localeCompare(a.fecha_inicio));
        const pasadosAgrupados = Object.values(pasados.reduce((acc, ev) => {
            const key = ev.evento_id || ev.id || `${ev.fecha_inicio}_${ev.fecha_fin || ev.fecha_inicio}_${ev.tipo}`;
            if (!acc[key]) acc[key] = { ...ev, items: [ev] };
            else acc[key].items.push(ev);
            return acc;
        }, {}));
        
        tabContent = `
            <section class="emp-card glass" style="padding:24px; border-radius:24px; border:1px solid var(--border);">
                <h3 style="margin-top:0; font-size:0.95rem; font-weight:800; color:var(--text); margin-bottom:18px;">Historial de Eventos Pasados</h3>
                <div style="display:grid; gap:10px;">
                    ${pasadosAgrupados.length > 0 ? pasadosAgrupados.map(ev => `
                        <div style="display:grid; grid-template-columns:1fr auto; gap:12px; align-items:center; padding:14px 16px; border:1px solid var(--border); border-radius:16px; background:rgba(255,255,255,0.9);">
                            <div>
                                <div style="font-weight:800; font-size:0.84rem; color:var(--text);">${ev.tipo} ${ev.isGroup ? '(Agrupado)' : ''}</div>
                                <span style="margin-left:10px; font-size:0.75rem; color:var(--text-dim);">${window.fmtDateLegacy(ev.fecha_inicio)}${ev.fecha_fin && ev.fecha_fin !== ev.fecha_inicio ? ` — ${window.fmtDateLegacy(ev.fecha_fin)}` : ''}</span>
                            </div>
                            <div style="font-size:0.8rem; font-weight:600; color:${ev.estado === 'anulado' ? '#ef4444' : '#10b981'};">${ev.estado || 'Finalizado'}</div>
                        </div>
                    `).join('') : '<div style="padding:40px; text-align:center; opacity:0.4;">Sin registros históricos.</div>'}
                </div>
            </section>
        `;
    } else if (currentTab === 'vacations') {
        const vacs = (model.groupedVacs || []).sort((a,b) => b.fecha_inicio.localeCompare(a.fecha_inicio));
        
        tabContent = `
            <div style="display:grid; grid-template-columns: 1fr 300px; gap:24px;">
                <section class="emp-card glass" style="padding:24px; border-radius:24px; border:1px solid var(--border);">
                    <h3 style="margin-top:0; font-size:0.95rem; font-weight:800; color:var(--text); margin-bottom:18px;">Periodos de Vacaciones</h3>
                    <div style="display:grid; gap:10px;">
                        ${vacs.length > 0 ? vacs.map(ev => {
                            const days = Math.round((new Date((ev.fecha_fin || ev.fecha_inicio) + 'T12:00:00') - new Date(ev.fecha_inicio + 'T12:00:00')) / 86400000) + 1;
                            return `
                                <div style="display:flex; justify-content:space-between; align-items:center; padding:15px; background:var(--bg2); border-radius:15px; border:1px solid var(--border);">
                                    <div>
                                        <div style="font-weight:800; font-size:0.9rem;">${window.fmtDateLegacy(ev.fecha_inicio)}${ev.fecha_fin && ev.fecha_fin !== ev.fecha_inicio ? ` — ${window.fmtDateLegacy(ev.fecha_fin)}` : ''}</div>
                                        <div style="font-size:0.75rem; color:var(--text-dim); margin-top:3px;">${days} d&iacute;as naturales ${ev.isGroup ? '(Agrupados)' : ''}</div>
                                    </div>
                                    <span class="status-pill ${ev.estado === 'activo' ? 'activo' : 'baja'}">${ev.estado || 'activo'}</span>
                                </div>
                            `;
                        }).join('') : '<div style="padding:60px; text-align:center; opacity:0.4;">No hay periodos de vacaciones registrados este año.</div>'}
                    </div>
                </section>
                <section class="emp-card glass" style="padding:20px; border-radius:24px; border:1px solid var(--border); background:rgba(37,99,235,0.05);">
                    <h4 style="margin:0 0 15px; font-size:0.8rem; font-weight:800; text-transform:uppercase; color:var(--accent);">Desglose del Saldo</h4>
                        <div style="display:flex; flex-direction:column; gap:12px;">
                            <div style="display:flex; justify-content:space-between; font-size:0.85rem;"><span>Derecho Anual:</span> <strong>${model.vacaciones.derechoAnual} d&iacute;as</strong></div>
                            <div style="display:flex; justify-content:space-between; font-size:0.85rem;"><span>Consumidas:</span> <strong style="color:#ef4444;">- ${model.vacaciones.usadas} d&iacute;as</strong></div>
                            <div style="display:flex; justify-content:space-between; font-size:0.85rem;"><span>Total planificado año:</span> <strong>${model.vacaciones.planificadas} d&iacute;as</strong></div>
                            <div style="display:flex; justify-content:space-between; font-size:0.85rem;"><span>Futuras / Pendientes:</span> <strong style="color:#2563eb;">${model.vacaciones.previstas} d&iacute;as</strong></div>
                            <div style="display:flex; justify-content:space-between; font-size:0.85rem;"><span>Ajustes:</span> <strong>${model.vacaciones.saldo >= 0 ? '+' : ''}${model.vacaciones.saldo} d&iacute;as</strong></div>
                            <div style="margin-top:10px; padding-top:10px; border-top:1px dashed var(--border); display:flex; justify-content:space-between; font-weight:800; font-size:1rem; color:${model.vacaciones.neto < 0 ? '#ef4444' : '#10b981'};">
                                <span>${model.vacaciones.neto < 0 ? 'Exceso Planificado' : 'Saldo Neto'}:</span>
                                <span>${Math.abs(model.vacaciones.neto)} d&iacute;as</span>
                            </div>
                        </div>
                    </section>
            </div>
        `;
    } else if (currentTab === 'config') {
        tabContent = `
            <div class="emp-grid" style="display:grid; grid-template-columns: 1fr 1fr; gap:20px;">
                <div class="span-6">
                    <div class="emp-profile-field"><label>Nombre Completo</label><input type="text" id="edit-emp-nombre" value="${emp.nombre || ''}" class="btn-premium" style="width:100%; margin-top:5px;"></div>
                    <div class="emp-profile-field" style="margin-top:15px;"><label>Email</label><input type="email" id="edit-emp-email" value="${emp.email || ''}" class="btn-premium" style="width:100%; margin-top:5px;"></div>
                    <div class="emp-profile-field" style="margin-top:15px;"><label>Tel&eacute;fono</label><input type="text" id="edit-emp-telefono" value="${emp.telefono || ''}" class="btn-premium" style="width:100%; margin-top:5px;"></div>
                    <div class="emp-profile-field" style="margin-top:15px;"><label>Tipo de Contrato</label>
                        <select id="edit-emp-tipo" class="btn-premium" style="width:100%; margin-top:5px;">
                            ${['fijo', 'apoyo', 'ocasional', 'sustituto'].map(tipo => `<option value="${tipo}" ${(emp.tipo || '').toLowerCase() === tipo ? 'selected' : ''}>${tipo.charAt(0).toUpperCase() + tipo.slice(1)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="emp-profile-field" style="margin-top:15px;"><label>D&iacute;as Vacaciones/A&ntilde;o</label><input type="number" id="edit-emp-vac-anuales" value="${emp.vacaciones_anuales || 44}" class="btn-premium" style="width:100%; margin-top:5px;"></div>
                    <div class="emp-profile-field" style="margin-top:15px;"><label>Ajuste Saldo (D&iacute;as)</label><input type="number" id="edit-emp-vac-ajuste" value="${emp.ajuste_vacaciones_dias || 0}" class="btn-premium" style="width:100%; margin-top:5px;"></div>
                    <div class="emp-profile-field" style="margin-top:15px;"><label>Ajuste Descansos</label><input type="number" value="${emp.ajuste_descansos_dias || 0}" class="btn-premium" style="width:100%; margin-top:5px;" readonly><small>Se regula desde Resumen con motivo obligatorio.</small></div>
                </div>
                <div class="span-6">
                    <div class="emp-profile-field"><label>Categor&iacute;a / Puesto</label><input type="text" id="edit-emp-puesto" value="${emp.puesto || ''}" class="btn-premium" style="width:100%; margin-top:5px;"></div>
                    <div class="emp-profile-field" style="margin-top:15px;"><label>Hotel Principal</label>
                        <select id="edit-emp-hotel" class="btn-premium" style="width:100%; margin-top:5px;">
                            <option value="">- Seleccionar -</option>
                            <option value="Cumbria Spa&Hotel" ${emp.hotel === 'Cumbria Spa&Hotel' ? 'selected' : ''}>Cumbria Spa&Hotel</option>
                            <option value="Sercotel Guadiana" ${emp.hotel === 'Sercotel Guadiana' ? 'selected' : ''}>Sercotel Guadiana</option>
                        </select>
                    </div>
                    <div class="emp-profile-field" style="margin-top:15px;"><label>Estado Operativo</label>
                        <select id="edit-emp-estado" class="btn-premium" style="width:100%; margin-top:5px;">
                            <option value="Activo" ${emp.estado === 'Activo' ? 'selected' : ''}>Activo</option>
                            <option value="Baja" ${emp.estado === 'Baja' ? 'selected' : ''}>Baja</option>
                            <option value="Excedencia" ${emp.estado === 'Excedencia' ? 'selected' : ''}>Excedencia</option>
                        </select>
                    </div>
                    <div class="emp-profile-field" style="margin-top:15px;"><label>ID Interno (Empresa)</label><input type="text" id="edit-emp-id-interno" value="${emp.id_interno || ''}" class="btn-premium" style="width:100%; margin-top:5px;"></div>
                </div>
                <div class="span-12" style="margin-top:20px;">
                    <button class="btn-publish-premium" onclick="window.saveEmployeeProfileInline()" style="width:auto; padding:14px 40px;">Guardar Cambios en Ficha</button>
                </div>
            </div>
        `;
    }

    body.innerHTML = `
        <div class="employee-profile-container" style="padding:10px;">
            ${headerHTML}
            ${kpiHTML}
            <div class="emp-content-area" style="min-height:400px;">
                ${tabContent}
            </div>
            <div style="margin-top:40px; padding-top:20px; border-top:1px solid var(--border); font-size:0.65rem; color:var(--text-dim); display:flex; justify-content:space-between;">
                <span>ID Técnico: ${emp.id}</span>
                <span>UUID: ${emp.uuid || 'N/A'}</span>
            </div>
        </div>
    `;
};

window.saveEmployeeProfileInline = async () => {
    const empId = window._employeeProfileId;
    const payload = {
        id: empId,
        nombre: $('#edit-emp-nombre').value,
        email: $('#edit-emp-email').value,
        telefono: $('#edit-emp-telefono').value,
        hotel: $('#edit-emp-hotel').value,
        hotel_id: $('#edit-emp-hotel').value,
        puesto: $('#edit-emp-puesto').value,
        tipo: $('#edit-emp-tipo').value,
        tipo_personal: $('#edit-emp-tipo').value,
        contrato: $('#edit-emp-tipo').value,
        estado: $('#edit-emp-estado').value,
        activo: $('#edit-emp-estado').value === 'Activo',
        id_interno: $('#edit-emp-id-interno').value,
        vacaciones_anuales: Number($('#edit-emp-vac-anuales').value || 44),
        ajuste_vacaciones_dias: Number($('#edit-emp-vac-ajuste').value || 0),
        updated_at: new Date().toISOString()
    };
    try {
        await window.TurnosDB.upsertEmpleado(payload);
        alert('Ficha de empleado actualizada correctamente.');
        // Recargar datos globales y refrescar UI
        if (window.populateEmployees) await window.populateEmployees();
        window.renderEmployeeProfile();
    } catch (e) {
        alert('Error al guardar: ' + e.message);
    }
};
// ==========================================
// 2. EXCEL SOURCE LOADER - delegado a excel-loader.js
// ==========================================
// La función loadExcelSourceRows() la provee window.ExcelLoader (excel-loader.js).
// window._sharedExcelSourceRows es la caché compartida con index y mobile.

// ==========================================
// 3. RENDER PREVIEW (WEEKLY / MONTHLY)
// ==========================================
window._previewMode = 'weekly';
window.switchPreviewMode = (mode) => {
    window._previewMode = mode;
    
    // UI Toggle
    const btnW = document.getElementById('btnViewWeekly');
    const btnM = document.getElementById('btnViewMonthly');
    if (btnW) btnW.classList.toggle('active', mode === 'weekly');
    if (btnM) btnM.classList.toggle('active', mode === 'monthly');
    
    window.DateManager.init();
    window.renderPreview();
};

window.addIsoDays = (iso, days) => {
    if (!iso) return '';
    const date = new Date(`${iso}T12:00:00`);
    date.setDate(date.getDate() + days);
    return window.isoDate(date);
};

window.getFechasSemana = (fechaSemanaStr) => {
    if (!fechaSemanaStr) return [];

    let lunes = null;
    if (/^\d{2}\/\d{2}\/\d{2}$/.test(fechaSemanaStr)) {
        const [d, m, y] = fechaSemanaStr.split('/');
        const year = 2000 + parseInt(y, 10);
        lunes = new Date(year, Number(m) - 1, Number(d), 12, 0, 0, 0);
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(fechaSemanaStr)) {
        const [y, m, d] = fechaSemanaStr.split('-').map(Number);
        lunes = new Date(y, m - 1, d, 12, 0, 0, 0);
    } else {
        lunes = new Date(fechaSemanaStr);
    }

    if (!lunes || isNaN(lunes.getTime())) return [];

    const fechas = [];
    for (let i = 0; i < 7; i++) {
        const f = new Date(lunes);
        f.setDate(lunes.getDate() + i);
        fechas.push(window.isoDate(f));
    }

    return fechas;
};

window.getWeekStartISO = (iso) => {
    if (!iso) return '';
    return window.isoDate(window.getMonday(new Date(`${iso}T12:00:00`)));
};

window.getDayOffsetFromWeek = (weekStart, date) => {
    if (!weekStart || !date) return 0;
    const from = new Date(`${weekStart}T12:00:00`).getTime();
    const to = new Date(`${date}T12:00:00`).getTime();
    const diff = Math.round((to - from) / 86400000);
    return Math.max(0, Math.min(6, diff));
};

window.buildPuestoId = (hotelId, rowIndex) => `${hotelId}::${String(rowIndex).padStart(3, '0')}`;

window.normalizePreviewTurno = (value) => {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    const normalizedRaw = raw
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (
        normalizedRaw === 'p' ||
        normalizedRaw === 'tp' ||
        normalizedRaw.includes('t/p') ||
        normalizedRaw.includes('turno partido') ||
        normalizedRaw.includes('partido')
    ) {
        return 'TP';
    }
    if (window.ExcelLoader?.shiftFromExcel) return window.ExcelLoader.shiftFromExcel(raw);
    return raw;
};

window.shortIncidencia = (value) => {
    const upper = String(value || '').toUpperCase();
    if (upper.startsWith('VAC')) return 'VAC';
    if (upper.startsWith('BAJA')) return 'BAJA';
    if (upper.startsWith('PERM')) return 'PERM';
    return upper || '';
};

window.createPuestosPreviewModel = ({
    hotel,
    dates = [],
    sourceRows = [],
    rows = [],
    allRows = [],
    eventos = [],
    employees = []
} = {}) => {
    // 1. INICIALIZACIÓN DE DATOS BASE
    const baseRowsFlat = [];
    const puestosMap = new Map();
    const ausenciaSustitucionMap = new Map(); // normSustitutoId -> [{ titularId, normTitular, fi, ff }]

    // A) Construir baseRows y puestos para el índice
    sourceRows.forEach(sRow => {
        const puestoId = window.buildPuestoId(hotel, sRow.rowIndex);
        if (!puestosMap.has(puestoId)) {
            puestosMap.set(puestoId, {
                puesto_id: puestoId,
                hotel_id: hotel,
                rowIndex: sRow.rowIndex,
                label: `Puesto ${String((sRow.rowIndex || 0) + 1).padStart(2, '0')}`,
                excelLabel: String(sRow.displayName || sRow.empleadoId || '').trim(),
                asignaciones: {}
            });
        }
        
        dates.forEach((date, idx) => {
            const turnoExcel = sRow.values[idx] || null;
            
            // PRIORIZAR SUPABASE: Si existe un turno en la base de datos, sobrescribe al Excel.
            const sRowCanonical = (window.ShiftResolver?.getCanonicalEmployeeId ? window.ShiftResolver.getCanonicalEmployeeId(sRow.empleadoId || sRow.displayName, { employees }) : null) || window.normalizeId(sRow.empleadoId);
            const matchEmp = (r) => {
                const rCanonical = (window.ShiftResolver?.getCanonicalEmployeeId ? window.ShiftResolver.getCanonicalEmployeeId(r.empleado_id, { employees }) : null) || window.normalizeId(r.empleado_id);
                return (sRowCanonical && rCanonical && sRowCanonical === rCanonical) || 
                       window.normalizeId(r.empleado_id) === window.normalizeId(sRow.empleadoId) || 
                       window.normalizeId(r.empleado_id) === window.normalizeId(sRow.displayName);
            };

            const overrideDbRow = (rows || []).find(r => r.fecha === date && matchEmp(r) && (!r.hotel_id || window.normalizeId(r.hotel_id) === window.normalizeId(hotel)));
            const otherHotelDbRow = (allRows.length > 0 ? allRows : (rows || [])).find(r => r.fecha === date && matchEmp(r) && r.hotel_id && window.normalizeId(r.hotel_id) !== window.normalizeId(hotel));

            let turno = null;
            if (overrideDbRow) {
                turno = overrideDbRow.turno;
            } else if (otherHotelDbRow) {
                turno = '—';
            } else {
                turno = turnoExcel;
            }
            if (sRow.values) sRow.values[idx] = turno;

            baseRowsFlat.push({
                empleadoId: sRow.empleadoId,
                fecha: date,
                turno: turno
            });
            puestosMap.get(puestoId).asignaciones[date] = {
                puesto_id: puestoId,
                hotel_id: hotel,
                fecha: date,
                turno_base: turno,
                titular_id: sRow.empleadoId
            };
        });
    });

    // --- IDENTITY REGISTRY (V12.5 Profile-First Normalization) ---
    const idMap = new Map(); // Normalized ID -> Canonical UUID
    const nameToIds = new Map(); // Normalized Name -> Set of Canonical UUIDs
    employees.forEach(e => {
        const canonicalId = e.id;
        const normId = window.normalizeId(e.id);
        const normName = window.normalizeId(e.nombre);
        idMap.set(normId, canonicalId);
        if (!nameToIds.has(normName)) nameToIds.set(normName, new Set());
        nameToIds.get(normName).add(canonicalId);
    });

    const resolveId = (raw) => {
        if (!raw) return null;
        const norm = window.normalizeId(raw);
        if (idMap.has(norm)) return idMap.get(norm);
        const ids = nameToIds.get(norm);
        if (ids && ids.size === 1) return Array.from(ids)[0];
        return raw; 
    };

    const getDisplayName = (id, rowRaw = null) => {
        const canonicalId = resolveId(id);
        const norm = window.normalizeId(canonicalId);
        const profile = employees.find(e => window.normalizeId(e.id) === norm || window.normalizeId(e.nombre) === norm);
        
        return (
            profile?.display_name ||
            profile?.nombre ||
            profile?.name ||
            rowRaw?.displayName ||
            rowRaw?.nombre ||
            (id && !String(id).includes('-') ? id : (rowRaw?.empleadoId || id))
        );
    };

    // --- EVENTOS VIRTUALES DE CESE (BAJA EMPRESA) ---
    const virtualCeseEventos = [];
    if (dates.length > 0) {
        const firstDate = dates[0];
        const lastDate = dates[dates.length - 1];
        
        employees.forEach(emp => {
            if (!emp) return;
            const normEmp = resolveId(emp.id);
            
            // Si ya tiene un evento en eventos (VAC, IT...), preferimos no duplicar
            const tieneEventoValido = eventos.some(ev => {
                const t = window.normalizeTipo(ev.tipo);
                const isAbs = ['VAC', 'BAJA', 'PERM', 'PERMISO', 'FORMACION'].includes(t);
                const isAct = window.normalizeEstado(ev.estado) !== 'anulado';
                const matchEmp = window.normalizeId(ev.empleado_id) === normEmp || window.normalizeId(ev.nombre) === normEmp;
                return isAbs && isAct && matchEmp;
            });
            if (tieneEventoValido) return;

            const isTerminated = window.TurnosRules?.isEmployeeTerminated
                ? window.TurnosRules.isEmployeeTerminated(emp, firstDate)
                : false;

            if (isTerminated) {
                virtualCeseEventos.push({
                    id: 'cese-' + emp.id,
                    tipo: 'BAJA_EMPRESA',
                    estado: 'activo',
                    empleado_id: emp.id,
                    empleado_destino_id: null,
                    fecha_inicio: firstDate,
                    fecha_fin: lastDate,
                    hotel_origen: emp.hotel_id || hotel,
                    observaciones: 'Cese de contrato / Baja de empresa'
                });
            }

        });
    }

    const eventosCalculados = [...eventos, ...virtualCeseEventos];

    // --- RESOLUCIÓN AUTOMÁTICA DE VACACIONISTAS PARA EVENTOS SIN SUSTITUTO ---
    const yaAsignadasSust = new Set();
    eventosCalculados.forEach(ev => {
        const tipo = window.normalizeTipo(ev.tipo);
        if (!['VAC', 'BAJA', 'PERM', 'PERMISO', 'FORMACION'].includes(tipo) && !window.isOtraAusencia?.(ev)) return;
        
        // Obtener sustituto
        let sRaw = ev.empleado_destino_id || ev.sustituto_id || ev.sustituto || ev.payload?.sustituto_id || ev.payload?.sustituto || ev.participante_b || ev.destino_id;
        const hadExplicitSustituto = !!sRaw;
        
        // VALIDACIÓN CESE: Si el sustituto está dado de baja (cesado) en las fechas del evento, anular la sustitución
        if (sRaw) {
            const normS = resolveId(sRaw);
            const sustProfile = employees.find(e => 
                window.normalizeId(e.id) === window.normalizeId(normS) || 
                window.normalizeId(e.nombre) === window.normalizeId(normS) ||
                window.normalizeId(e.id_interno) === window.normalizeId(normS)
            );

            const isSustTerminated = sustProfile && window.TurnosRules?.isEmployeeTerminated
                ? window.TurnosRules.isEmployeeTerminated(sustProfile, ev.fecha_inicio)
                : false;
            if (isSustTerminated) {
                sRaw = null;
                ev._skipAutoSustituto = hadExplicitSustituto;
                ev.empleado_destino_id = null;
                ev.sustituto_id = null;
                ev.sustituto = null;
                ev.destino_id = null;
                ev.participante_b = null;
                if (ev.payload) {
                    ev.payload.sustituto_id = null;
                    ev.payload.sustituto = null;
                    ev.payload.sustituto_nombre = null;
                }
            }


        }

        if (sRaw) {
            const normS = resolveId(sRaw);
            const canonicalSust = window.ShiftResolver?.getCanonicalEmployeeId ? window.ShiftResolver.getCanonicalEmployeeId(normS, { baseIndex: { aliasesEmpleado: new Map() } }) : normS;
            if (canonicalSust) yaAsignadasSust.add(canonicalSust);
        }
    });


    // Ausencias sin sustituto explícito se gestionan internamente sin generar filas operativas fantasmas.

    // B) Construir mapa de sustituciones por ausencia (VAC, BAJA, PERMISO, FORMACION, BAJA_EMPRESA)

    eventosCalculados.forEach(ev => {
        const tipo = window.normalizeTipo(ev.tipo);
        if (!['VAC', 'BAJA', 'PERM', 'PERMISO', 'FORMACION', 'BAJA_EMPRESA'].includes(tipo) && !window.isOtraAusencia?.(ev)) return;
        if (window.normalizeEstado(ev.estado) === 'anulado') return;
        if (window.eventoPerteneceAHotel && !window.eventoPerteneceAHotel(ev, hotel)) return;

        const sustitutoRaw = ev.empleado_destino_id || ev.sustituto_id ||
            ev.sustituto || ev.payload?.sustituto_id || ev.payload?.sustituto || ev.payload?.sustituto_nombre;
        if (!sustitutoRaw) return;

        const titularRaw = ev.empleado_id;
        if (!titularRaw) return;

        const normSust = window.normalizeId(sustitutoRaw);
        const fi = window.normalizeDate(ev.fecha_inicio);
        const ff = window.normalizeDate(ev.fecha_fin || ev.fecha_inicio);

        const normTitularChk = resolveId(titularRaw);
        const titularRowMatch = sourceRows.find(r => resolveId(r.empleadoId) === normTitularChk);
        if (!titularRowMatch) return;

        const titularIdReal = titularRowMatch.empleadoId;
        const normTitularReal = window.normalizeId(titularIdReal);

        if (!ausenciaSustitucionMap.has(normSust)) {
            ausenciaSustitucionMap.set(normSust, []);
        }
        ausenciaSustitucionMap.get(normSust).push({
            titularId: titularIdReal,
            normTitular: normTitularReal,
            sustitutoRaw,
            fi,
            ff,
            doble_turno: !!(ev.payload?.doble_turno || ev.doble_turno),
            ev
        });
    });

    // 2. CONSTRUIR ÍNDICE GLOBAL (con visibilidad de sustituciones)
    const { baseIndex } = window.buildIndices(employees, eventosCalculados, baseRowsFlat);

    baseIndex.ausenciaSustitucionMap = ausenciaSustitucionMap;
    window._lastBaseIndex = baseIndex;

    const puestos = Array.from(puestosMap.values()).sort((a, b) => {
        const valA = a.rowIndex === null || a.rowIndex === undefined ? 99999 : a.rowIndex;
        const valB = b.rowIndex === null || b.rowIndex === undefined ? 99999 : b.rowIndex;
        return valA - valB;
    });

    // Re-mapear el puestoOrden visual para que sea correlativo 1..N según el orden final
    puestos.forEach((p, idx) => {
        p.puestoOrden = idx + 1;
    });

    // 3. FUNCIONES DE RESOLUCIÓN

    const getCelda = (puestoId, fecha) => {
        const puesto = puestosMap.get(puestoId);
        if (!puesto) return null;
        const asig = puesto.asignaciones[fecha];
        if (!asig) return null;

        const res = window.resolveEmployeeDay({
            empleado: employees.find(e => window.normalizeId(e.id) === window.normalizeId(asig.titular_id) || window.normalizeId(e.nombre) === window.normalizeId(asig.titular_id)),
            empleadoId: asig.titular_id,
            hotel,
            fecha,
            turnoBase: asig.turno_base,
            eventos: eventosCalculados,
            baseIndex,
            allEvents: eventosCalculados,
            resolveId: resolveId
        });


        return {
            turno: res.turno,
            titular: getDisplayName(asig.titular_id),
            real: getDisplayName(res.empleadoId),
            incidencia: res.incidencia,
            puesto_id: puestoId,
            hotel_id: hotel,
            fecha,
            turno_base: res.turnoBase,
            titular_id: asig.titular_id,
            real_id: res.empleadoId,
            cobertura: !!res.sustitutoId || (res.empleadoId !== asig.titular_id),
            cambio: res.cambio,
            intercambio: res.intercambio,
            _finalState: res
        };
    };

    const baseGetTurnoEmpleado = (empleadoId, fecha) => {
        const normEmpId = window.normalizeId(empleadoId);
        const empCanonical = (window.ShiftResolver?.getCanonicalEmployeeId ? window.ShiftResolver.getCanonicalEmployeeId(empleadoId, { employees }) : null) || normEmpId;
        const profile = employees.find(e => {
            const eCan = (window.ShiftResolver?.getCanonicalEmployeeId ? window.ShiftResolver.getCanonicalEmployeeId(e.id, { employees }) : null) || window.normalizeId(e.id);
            return eCan === empCanonical || window.normalizeId(e.id) === normEmpId || window.normalizeId(e.nombre) === normEmpId;
        });
        const titularRow = sourceRows.find(r => {
            const rCan = (window.ShiftResolver?.getCanonicalEmployeeId ? window.ShiftResolver.getCanonicalEmployeeId(r.empleadoId || r.displayName, { employees }) : null) || window.normalizeId(r.empleadoId);
            return (empCanonical && rCan && empCanonical === rCan) || window.normalizeId(r.empleadoId) === normEmpId || window.normalizeId(r.displayName) === normEmpId;
        });
        const dateIdx = dates.indexOf(fecha);
        const turnoBase = (titularRow && dateIdx !== -1) ? (titularRow.values[dateIdx] || null) : null;
        
        return window.resolveEmployeeDay({
            empleado: profile || { id: empleadoId, nombre: getDisplayName(empleadoId) },
            empleadoId,
            hotel,
            fecha,
            turnoBase,
            eventos: eventosCalculados,
            baseIndex,
            allEvents: eventosCalculados,
            resolveId: resolveId
        });
    };

    const getTurnoEmpleadoExtended = (empleadoId, fecha) => {
        const normEmpId = window.normalizeId(empleadoId);
        if (ausenciaSustitucionMap.has(normEmpId)) {
            const coberturas = ausenciaSustitucionMap.get(normEmpId);
            for (const cob of coberturas) {
                if (fecha >= cob.fi && fecha <= cob.ff) {
                    const titularRow = sourceRows.find(r => {
                        const rCan = (window.ShiftResolver?.getCanonicalEmployeeId ? window.ShiftResolver.getCanonicalEmployeeId(r.empleadoId || r.displayName, { employees }) : null) || window.normalizeId(r.empleadoId);
                        return (rCan && rCan === cob.normTitular) || window.normalizeId(r.empleadoId) === cob.normTitular || window.normalizeId(r.displayName) === cob.normTitular;
                    });
                    const dateIdx = dates.indexOf(fecha);
                    const titularTurnoBase = (titularRow && dateIdx !== -1) ? (titularRow.values[dateIdx] || null) : null;
                    const profile = employees.find(e => window.normalizeId(e.id) === normEmpId || window.normalizeId(e.nombre) === normEmpId);
                    
                    // Buscar si el sustituto tiene turno propio en DB o en su fila base
                    const empRow = sourceRows.find(r => {
                        const rCan = (window.ShiftResolver?.getCanonicalEmployeeId ? window.ShiftResolver.getCanonicalEmployeeId(r.empleadoId || r.displayName, { employees }) : null) || window.normalizeId(r.empleadoId);
                        return (rCan && rCan === normEmpId) || window.normalizeId(r.empleadoId) === normEmpId || window.normalizeId(r.displayName) === normEmpId;
                    });
                    const empOwnTurno = (empRow && dateIdx !== -1) ? (empRow.values[dateIdx] || null) : null;
                    const empOverrideDb = (rows || []).find(r => r.fecha === fecha && (window.normalizeId(r.empleado_id) === normEmpId || window.normalizeId(r.empleado_id) === window.normalizeId(empleadoId)));

                    let turnoBase = titularTurnoBase;
                    if (empOverrideDb && empOverrideDb.turno) {
                        turnoBase = empOverrideDb.turno;
                    } else if (empOwnTurno && (String(empOwnTurno).includes('/') || String(empOwnTurno).includes('+') || String(empOwnTurno).toLowerCase().includes('mn'))) {
                        turnoBase = empOwnTurno;
                    } else if (cob.doble_turno || cob.ev?.payload?.doble_turno) {
                        turnoBase = `${empOwnTurno || 'M'}/${titularTurnoBase || 'N'}`;
                    }

                    const res = window.resolveEmployeeDay({
                        empleado: profile || { id: empleadoId, nombre: getDisplayName(empleadoId) },
                        empleadoId,
                        hotel,
                        fecha,
                        turnoBase,
                        eventos: eventosCalculados,
                        baseIndex,
                        allEvents: eventosCalculados,
                        resolveId: resolveId
                    });


                    // CESE DE EMPRESA: Si el empleado está dado de baja, respetar el '—' sin sobreescribir con el turno base del titular
                    if (res.esBajaEmpresa) {
                        return { ...res, _finalState: res };
                    }

                    const isExplicitDescanso = turnoBase === 'D' || turnoBase === 'Descanso';
                    const isBaseDescanso = !turnoBase || turnoBase === '—';
                    const isDobleTurno = turnoBase && (String(turnoBase).includes('/') || String(turnoBase).includes('+') || String(turnoBase).toLowerCase().includes('mn'));
                    const shouldKeepResolvedTurno = isDobleTurno || res.intercambio || res.origen === 'CAMBIO_TURNO' || res.origen === 'INTERCAMBIO_TURNO' || isBaseDescanso || !!res.horario;
                    const turnoOperativo = (isExplicitDescanso && !res.intercambio && res.origen !== 'CAMBIO_TURNO' && res.origen !== 'INTERCAMBIO_TURNO') ? 'D' : (shouldKeepResolvedTurno ? res.turno : (turnoBase || res.turno));

                    const finalRes = {
                        ...res,
                        turno: res.incidencia ? res.turno : turnoOperativo,
                        turnoFinal: res.incidencia ? res.turno : turnoOperativo,
                        rol: 'sustituto',
                        sustitucion: true,
                        titular: cob.titularId,
                        _finalState: res
                    };
                    return finalRes;
                }
            }
        }
        const res = baseGetTurnoEmpleado(empleadoId, fecha);
        return { ...res, _finalState: res };
    };


    const getEmployees = (viewType = 'weekly') => {
        const firstDate = dates[0] || '';
        const operationalRows = [];
        const absentRows = [];
        const extraRefuerzoRows = [];
        const assignedNorms = new Set(); // IDs canónicos colocados en puestos operativos
        
        const uCtx = window.ShiftResolver.createIdentityContext({ baseIndex });

        // 1. PRE-PROCESAR ESTADO DE LA SEMANA
        const weekStatus = new Map(); // normTitular -> { tipo, sustitutoId, ... }
        const substitutesMap = new Map(); // normSustituto -> { normTitular, ... }
        const activeSubstitutes = new Map(); // canonicalSust -> { normSust, rawSust, normTitular, ev }
        
        const weekStart = dates[0] || '';
        const weekEnd = dates[6] || '';

        eventosCalculados.forEach(ev => {
            const tipo = window.normalizeTipo(ev.tipo);
            if (!['VAC', 'BAJA', 'PERM', 'PERMISO', 'FORMACION', 'BAJA_EMPRESA'].includes(tipo) && !window.isOtraAusencia?.(ev)) return;
            if (window.normalizeEstado(ev.estado) === 'anulado') return;
            if (window.eventoPerteneceAHotel && !window.eventoPerteneceAHotel(ev, hotel)) return;

            const eventStart = window.normalizeDate(ev.fecha_inicio);
            const eventEnd = window.normalizeDate(ev.fecha_fin || ev.fecha_inicio);
            // Explicit intersection check:
            if (!(eventStart <= weekEnd && eventEnd >= weekStart)) return;

            const tId = ev.empleado_id || ev.titular_id || ev.participante_a || ev.empleado;
            if (!tId) return;
            const normT = resolveId(tId);
            
            let sRaw = window.getOtroEmpleadoDelCambio ? window.getOtroEmpleadoDelCambio(ev, tId, uCtx) : null;
            if (!sRaw) {
                sRaw = ev.empleado_destino_id || ev.sustituto_id || ev.sustituto || ev.payload?.sustituto_id || ev.payload?.sustituto || ev.participante_b || ev.destino_id;
            }

            const normS = resolveId(sRaw);

            
            if (normS) {
                const canonicalSust = window.ShiftResolver.getCanonicalEmployeeId(normS, uCtx);
                if (canonicalSust) {
                    activeSubstitutes.set(canonicalSust, {
                        normSust: normS,
                        rawSust: sRaw,
                        normTitular: normT,
                        ev: ev
                    });
                }
            }

            const existing = weekStatus.get(normT);
            if (existing && existing.sustitutoId && !sRaw) return;

            const statusData = { 
                tipo, 
                sustitutoId: normS, 
                rawSust: sRaw, 
                titularId: tId,
                event_id: ev.id,
                payload: ev.payload,
                meta: ev.meta
            };
            weekStatus.set(normT, statusData);
            if (normS) substitutesMap.set(normS, statusData);
        });


        // 2. PROCESAR FILAS EXCEL (ESTRUCTURA BASE)
        sourceRows.forEach(r => {
            if (!r.empleadoId || String(r.empleadoId).trim() === '') return;
            if (String(r.empleadoId || '').includes('---') || String(r.empleadoId || '').includes('___')) return;
            
            const normTitular = resolveId(r.empleadoId);

            // FILTRO DE PERTENENCIA A HOTEL: Si este empleado de la fila de Excel base
            // pertenece a otro hotel en la plantilla de Supabase, y no es de tipo 'sustituto' o 'apoyo',
            // y no tiene este hotel asignado en sus hoteles_asignados, lo omitimos.
            const normTitularKey = window.normalizeId ? window.normalizeId(normTitular) : String(normTitular || '').trim().toLowerCase();
            const empProfile = employees.find(e => {
                const nId = window.normalizeId ? window.normalizeId(e.id) : String(e.id || '').toLowerCase();
                const nNom = window.normalizeId ? window.normalizeId(e.nombre) : String(e.nombre || '').toLowerCase();
                const nInt = window.normalizeId ? window.normalizeId(e.id_interno) : String(e.id_interno || '').toLowerCase();
                return nId === normTitularKey || nNom === normTitularKey || nInt === normTitularKey;
            });
            // FILTRO DE PERTENENCIA A HOTEL:
            // Solo aplica a partir de la reestructuracion (26/10/2026 en adelante).
            // Para fechas anteriores (< 2026-10-26), se respetan los hoteles historicos (Federico en Guadiana, Cristina en Cumbria).
            // Ademas, si el empleado tiene turnos reales en esta semana en este hotel, NUNCA se omite.
            const hasRealShifts = Array.isArray(r.values) && r.values.some(v => v && v !== '—' && v !== '-' && v !== '');
            const isPostTransfer = (r.week_start || r.weekStart || firstDate) >= '2026-10-26';

            if (isPostTransfer && !hasRealShifts && empProfile) {
                const empHotelId = window.normalizeId(empProfile.hotel_id);
                const currentHotelId = window.normalizeId(hotel);
                if (empHotelId && empHotelId !== currentHotelId) {
                    const tipoNorm = String(empProfile.tipo_personal || empProfile.tipo || empProfile.contrato || '').toLowerCase();
                    const puestoNorm = String(empProfile.puesto || '').toLowerCase();
                    const esMovil = tipoNorm.includes('sustituto') || tipoNorm.includes('apoyo') || puestoNorm.includes('vacac');
                    
                    const hotelesAsignados = String(empProfile.hoteles_asignados || '').toLowerCase();
                    const tieneAsignadoEsteHotel = hotelesAsignados.includes(currentHotelId);

                    if (!esMovil && !tieneAsignadoEsteHotel) {
                        return;
                    }
                }
            }

            let v9Order = window.getV9ExcelOrder(hotel, r.week_start || firstDate, r.empleadoId);
            if (v9Order === null || v9Order === undefined) {
                const hKey = window.normalizeV9Key ? window.normalizeV9Key(hotel) : String(hotel || '').trim().toLowerCase();
                const wKey = r.week_start || firstDate;
                const weekData = window.v9ExcelOrderMap && window.v9ExcelOrderMap[hKey] ? window.v9ExcelOrderMap[hKey][wKey] : null;
                const maxWeekOrder = weekData ? Math.max(0, ...Object.values(weekData).map(it => it.order || 0)) : 0;
                const pOrder = (empProfile?.orden && empProfile.orden > 0) ? empProfile.orden : ((empProfile?.tipo_personal === 'apoyo') ? 50 : 99);
                v9Order = maxWeekOrder > 0 ? (maxWeekOrder + 10 + pOrder) : (pOrder || 999);
            }
            const status = weekStatus.get(normTitular);


            // CASO A: TITULAR ESTÁ AUSENTE
            if (status) {
                const titularName = getDisplayName(r.empleadoId, r);
                if (status.tipo !== 'BAJA_EMPRESA') {
                    absentRows.push({
                        ...r,
                        employee_id: r.empleadoId,
                        nombre: titularName,
                        nombreVisible: titularName,
                        isAbsentInformative: true,
                        rowType: 'ausencia_informativa',
                        puestoOrden: v9Order + 1000,
                        evento_id: status.event_id,
                        titularOriginalId: r.empleadoId
                    });
                }

                let occupantId = null;
                let isSustitucion = false;
                let isVacante = false;

                if (status.sustitutoId) {
                    occupantId = status.sustitutoId;
                    isSustitucion = true;
                } else {
                    // Si no hay un sustituto explícito asignado al evento,
                    // la ausencia se cubre internamente con la plantilla o los turnos de cuadrante.
                    // Bajo ninguna circunstancia generar una fila operativa vacante fantasma.
                    return;
                }

                const normOcc = resolveId(occupantId);
                const canonicalOcc = window.ShiftResolver.getCanonicalEmployeeId(normOcc, uCtx);
                if (isSustitucion && canonicalOcc && assignedNorms.has(canonicalOcc)) {
                    return;
                }

                const occProfile = employees.find(e => window.normalizeId(e.id) === normOcc || window.normalizeId(e.nombre) === normOcc);
                const occName = isVacante ? 'VACANTE' : getDisplayName(occupantId, { nombre: status.rawSust });
                operationalRows.push({
                    ...r,
                    employee_id: occupantId,
                    empleadoId: occupantId,
                    nombre: occName,
                    nombreVisible: occName,
                    displayName: occName,
                    isVacante,
                    isSustitucion,
                    puestoOrden: v9Order,
                    tipo_personal: occProfile?.tipo_personal || 'fijo',
                    rowType: 'operativo',
                    titularOriginal: titularName,
                    titularOriginalId: r.empleadoId,
                    evento_id: status.event_id
                });
                if (occupantId && !isVacante && canonicalOcc) assignedNorms.add(canonicalOcc);

            } 
            // CASO B: TITULAR ESTÁ PRESENTE
            else {
                const canonicalTitular = window.ShiftResolver.getCanonicalEmployeeId(normTitular, uCtx);
                if (canonicalTitular && !assignedNorms.has(canonicalTitular)) {
                    // --- PRIORIDAD SUSTITUTO: Si este titular presente es un sustituto activo esta semana, omitir su fila base
                    // para permitir que ocupe de forma exclusiva la posición del titular al que sustituye,
                    // ÚNICAMENTE si el titular ausente está en sourceRows para poder ser ocupado. ---
                    if (activeSubstitutes.has(canonicalTitular)) {
                        const subInfo = activeSubstitutes.get(canonicalTitular);
                        const titularInSource = subInfo && sourceRows.some(sr => {
                            const cId = window.ShiftResolver.getCanonicalEmployeeId(resolveId(sr.empleadoId), uCtx);
                            return cId === window.ShiftResolver.getCanonicalEmployeeId(subInfo.normTitular, uCtx);
                        });
                        if (titularInSource) {
                            return;
                        }
                    }

                    // --- CESE CHECK: Si el empleado está dado de baja en TODOS los días de la semana, ocultar la fila ---
                    const empProfile = employees.find(e =>
                        window.normalizeId(e.id) === window.normalizeId(r.empleadoId) ||
                        window.normalizeId(e.nombre) === window.normalizeId(r.empleadoId)
                    );
                    const allTerminated = dates.length > 0 && dates.every(d =>
                        window.TurnosRules?.isEmployeeTerminated
                            ? window.TurnosRules.isEmployeeTerminated(empProfile, d)
                            : false
                    );
                    if (allTerminated) {
                        // Empleado cesado en toda la semana — omitir fila
                        assignedNorms.add(canonicalTitular);
                    } else {
                        const titularName = getDisplayName(r.empleadoId, r);
                        operationalRows.push({
                            ...r,
                            employee_id: r.empleadoId,
                            empleadoId: r.empleadoId,
                            nombre: titularName,
                            nombreVisible: titularName,
                            displayName: titularName,
                            puestoOrden: v9Order,
                            tipo_personal: empProfile?.tipo_personal || r.tipo_personal || 'fijo',
                            rowType: 'operativo',
                            titularOriginal: titularName
                        });
                        assignedNorms.add(canonicalTitular);
                    }
                }
            }
        });

        // 2.5 AÑADIR FILAS DE SUSTITUTOS ADICIONALES QUE NO TIENEN PUESTO OPERATIVO EN LA BASE Y NO HAN SIDO AGREGADOS
        activeSubstitutes.forEach((sub, canonicalSust) => {
            if (!assignedNorms.has(canonicalSust)) {

                const empProfile = employees.find(e => {
                    const cId = window.ShiftResolver.getCanonicalEmployeeId(e.id, uCtx);
                    return cId === canonicalSust;
                });
                const displayName = empProfile?.nombre || getDisplayName(sub.rawSust);
                const titularProfile = employees.find(e => {
                    const cId = window.ShiftResolver.getCanonicalEmployeeId(e.id, uCtx);
                    return cId === window.ShiftResolver.getCanonicalEmployeeId(sub.normTitular, uCtx);
                });
                const titularName = titularProfile?.nombre || getDisplayName(sub.normTitular);
                let v9Order = window.getV9ExcelOrder(hotel, firstDate, sub.normSust);
                if (v9Order === null || v9Order === undefined) {
                    const hKey = window.normalizeV9Key ? window.normalizeV9Key(hotel) : String(hotel || '').trim().toLowerCase();
                    const weekData = window.v9ExcelOrderMap && window.v9ExcelOrderMap[hKey] ? window.v9ExcelOrderMap[hKey][firstDate] : null;
                    const maxWeekOrder = weekData ? Math.max(0, ...Object.values(weekData).map(it => it.order || 0)) : 0;
                    const pOrder = (empProfile?.orden && empProfile.orden > 0) ? empProfile.orden : ((empProfile?.tipo_personal === 'apoyo') ? 50 : 99);
                    v9Order = maxWeekOrder > 0 ? (maxWeekOrder + 10 + pOrder) : (pOrder || 999);
                }
                
                operationalRows.push({
                    empleadoId: sub.normSust,
                    employee_id: sub.normSust,
                    nombre: displayName,
                    nombreVisible: displayName,
                    displayName: displayName,
                    rowIndex: v9Order,
                    puestoOrden: v9Order,
                    tipo_personal: empProfile?.tipo_personal || 'apoyo',
                    rowType: 'operativo',
                    weekStart: firstDate,
                    values: new Array(dates.length).fill(null),
                    isSubstituteRow: true,
                    titularOriginal: titularName,
                    titularOriginalId: sub.normTitular,
                    evento_id: sub.ev.id
                });
                assignedNorms.add(canonicalSust);
            }
        });

        // 3. PROCESAR REFUERZOS EXPLÍCITOS
        eventos.forEach(ev => {
            const isExplicitRef = Boolean(ev.isRefuerzo === true || ev.origen === 'refuerzo' || ev.payload?.tipo_modulo === 'refuerzo' || ev.meta?.refuerzo === true);
            if (!isExplicitRef) return;
            if (window.normalizeEstado(ev.estado) === 'anulado') return;
            if (window.eventoPerteneceAHotel && !window.eventoPerteneceAHotel(ev, hotel)) return;

            const fi = window.normalizeDate(ev.fecha_inicio);
            const ff = window.normalizeDate(ev.fecha_fin || ev.fecha_inicio);
            if (!dates.some(d => d >= fi && d <= ff)) return;

            const empId = ev.empleado_id;
            if (!empId) return;
            const normEmpId = resolveId(empId);
            const canonicalEmp = window.ShiftResolver.getCanonicalEmployeeId(normEmpId, uCtx);
            if (canonicalEmp && assignedNorms.has(canonicalEmp)) return;

            const empProfile = employees.find(e => window.normalizeId(e.id) === normEmpId || window.normalizeId(e.nombre) === normEmpId);
            const empName = getDisplayName(empId);
            extraRefuerzoRows.push({ 
                hotel, 
                employee_id: empId, 
                nombre: empName, 
                puestoOrden: 2000, 
                tipo_personal: empProfile?.tipo_personal || 'apoyo',
                rowType: 'refuerzo',
                origenOrden: 'refuerzo_explicito',
                evento_id: ev.id
            });
            if (canonicalEmp) assignedNorms.add(canonicalEmp);
        });

        // Sort rows deterministically:
        operationalRows.sort((a, b) => {
            const ordenA = Number.isFinite(a.puestoOrden) ? a.puestoOrden : Number.MAX_SAFE_INTEGER;
            const ordenB = Number.isFinite(b.puestoOrden) ? b.puestoOrden : Number.MAX_SAFE_INTEGER;
            if (ordenA !== ordenB) return ordenA - ordenB;
            
            const isSubA = a.isSubstituteRow ? 1 : 0;
            const isSubB = b.isSubstituteRow ? 1 : 0;
            if (isSubA !== isSubB) return isSubA - isSubB;

            // Tiebreaker 1: fijo > apoyo > ocasional
            const tipoRank = (e) => {
                const t = String(e.tipo_personal || e.tipoPersonal || e.tipo || 'fijo').toLowerCase();
                if (t === 'fijo') return 0;
                if (t === 'apoyo') return 1;
                return 2;
            };
            const rankDiff = tipoRank(a) - tipoRank(b);
            if (rankDiff !== 0) return rankDiff;

            const rolA = String(a.rol || a.puesto || '').toLowerCase();
            const rolB = String(b.rol || b.puesto || '').toLowerCase();
            const cmpRol = rolA.localeCompare(rolB);
            if (cmpRol !== 0) return cmpRol;

            const canonicalA = window.ShiftResolver.getCanonicalEmployeeId(a.employee_id, uCtx) || '';
            const canonicalB = window.ShiftResolver.getCanonicalEmployeeId(b.employee_id, uCtx) || '';
            const cmpId = canonicalA.localeCompare(canonicalB);
            if (cmpId !== 0) return cmpId;

            const nameA = window.normalizeId(a.nombre || '');
            const nameB = window.normalizeId(b.nombre || '');
            return nameA.localeCompare(nameB);
        });

        absentRows.sort((a, b) => {
            const ordenA = Number.isFinite(a.puestoOrden) ? a.puestoOrden : Number.MAX_SAFE_INTEGER;
            const ordenB = Number.isFinite(b.puestoOrden) ? b.puestoOrden : Number.MAX_SAFE_INTEGER;
            if (ordenA !== ordenB) return ordenA - ordenB;

            const canonicalA = window.ShiftResolver.getCanonicalEmployeeId(a.employee_id, uCtx) || '';
            const canonicalB = window.ShiftResolver.getCanonicalEmployeeId(b.employee_id, uCtx) || '';
            return canonicalA.localeCompare(canonicalB);
        });

        extraRefuerzoRows.sort((a, b) => {
            const canonicalA = window.ShiftResolver.getCanonicalEmployeeId(a.employee_id, uCtx) || '';
            const canonicalB = window.ShiftResolver.getCanonicalEmployeeId(b.employee_id, uCtx) || '';
            if (canonicalA !== canonicalB) return canonicalA.localeCompare(canonicalB);
            return (a.nombre || '').localeCompare(b.nombre || '');
        });

        // FILTRO FINAL DE CESE DE EMPRESA: eliminar filas de empleados cuyo contrato terminó
        // antes del primer día visible de la semana (independientemente de Caso A o B)
        const isCesadoEnSemana = (row) => {
            const empId = row.employee_id || row.empleadoId;
            if (!empId || !dates.length || !window.TurnosRules?.isEmployeeTerminated) return false;
            const profile = employees.find(e =>
                window.normalizeId(e.id) === window.normalizeId(empId) ||
                window.normalizeId(e.nombre) === window.normalizeId(empId) ||
                window.normalizeId(e.id_interno) === window.normalizeId(empId)
            );
            // Cesado si está baja en el PRIMER día de la semana (y por tanto en toda la semana)
            return profile ? window.TurnosRules.isEmployeeTerminated(profile, dates[0]) : false;
        };

        const hasAnyActivityInPeriod = (empId) => {
            return dates.some(d => {
                const res = getTurnoEmpleadoExtended(empId, d);
                if (!res) return false;
                if (res.incidencia || res.isAbsent) return true;
                const rawTurno = String(res.turno || res.turnoFinal || '').trim();
                return rawTurno && rawTurno !== '—' && rawTurno !== '-' && rawTurno !== '\u2014';
            });
        };

        return [...operationalRows, ...absentRows, ...extraRefuerzoRows].filter(r => {
            const validId = r.employee_id && !String(r.employee_id).includes('---') && !String(r.employee_id).includes('___');
            const isGhost = /^#?_dup_/i.test(r.employee_id) || /^#?_dup_/i.test(r.nombre);
            const validName = r.nombre && r.nombre !== 'Empleado' && r.nombre.trim().length > 1;
            if (!validId || !validName || isGhost) return false;
            // Ocultar empleados dados de baja antes del inicio de la semana
            if (isCesadoEnSemana(r)) return false;
            // Ocultar empleados que no tengan ningún turno, descanso ni ausencia en todo el periodo
            if (!r.isAbsentInformative && r.rowType !== 'ausencia_informativa' && !hasAnyActivityInPeriod(r.employee_id)) {
                return false;
            }
            return true;
        });

    };

    return {
        hotel,
        dates,
        puestos,
        getPuesto: (id) => puestosMap.get(id),
        getCelda,
        getTurnoEmpleado: getTurnoEmpleadoExtended,
        getCeldaByEmpleado: getTurnoEmpleadoExtended, // Alias para facilitar publicación
        getEmployees,
        getEmpleadosVisibles: (start, end) => getEmployees(),
        estaDeVacaciones: (empId, fechas) => (fechas || []).some(f => getTurnoEmpleadoExtended(empId, f).incidencia === 'VAC'),
        ordenarEmpleados: (emps) => emps,
        getEmployeeName: (id) => getDisplayName(id)
    };
};
// --- DIAGNÓSTICO DEL MODELO (Solicitado por el usuario) ---
window.debugPreviewModel = () => {
    const models = Object.values(window._previewPuestosModels || {});
    if (!models.length) {
        console.warn("[DEBUG_PREVIEW] No hay modelos activos en window._previewPuestosModels");
        return null;
    }
    
    // Tomar el primer modelo como referencia o agrupar
    const report = {
        hoteles: [...new Set(models.map(m => m.hotel))],
        empleadosPorHotel: {},
        baseIndexKeys: window._lastBaseIndex ? window._lastBaseIndex.porEmpleadoFecha.size : 0,
        eventos: window._lastEventos ? window._lastEventos.length : 0
    };
    
    models.forEach(m => {
        if (!report.empleadosPorHotel[m.hotel]) {
            const emps = m.getEmployees();
            report.empleadosPorHotel[m.hotel] = emps.map(e => e.displayName || e.employee_id);
        }
    });
    
    console.log("[DEBUG_PREVIEW_REPORT]", report);
    if (window._lastBaseIndex) {
        console.log("[BASE_INDEX_SAMPLE]", Array.from(window._lastBaseIndex.porEmpleadoFecha.keys()).slice(0, 10));
    }
    
    return report;
};

window.buildPuestoCellTitle = (celda) => {
    const parts = [
        `Puesto: ${celda.puesto_id}`,
        `Base: ${celda.turno_base || '-'}`,
        `Titular: ${celda.titular || '-'}`
    ];

    if (celda.incidencia) parts.push(`Incidencia: ${celda.incidencia}`);
    if (celda.real && celda.real !== celda.titular) parts.push(`Real: ${celda.real}`);
    if (celda.cambio && celda.turno !== celda.turno_base) {
        parts.push(`Cambio: ${celda.turno_base || '-'} -> ${celda.turno || '-'}`);
    }

    return parts.join('\n');
};

window.renderPuestoRowHeader = (puesto, referenceDate) => {
    const referencia = puesto?.asignaciones?.[referenceDate] || Object.values(puesto?.asignaciones || {})[0] || {};
    return `
        <div style="display:flex; flex-direction:column; gap:4px;">
            <span style="font-weight:800; color:#0f172a; font-size:0.82rem;">${escapeHtml(puesto?.label || puesto?.puesto_id || 'Puesto')}</span>
            <span style="color:#64748b; font-size:0.72rem;">${escapeHtml(referencia.titular_nombre || puesto?.excelLabel || 'Sin titular')}</span>
        </div>
    `;
};

window.renderPuestoCell = (celda) => {
    const shiftKey = window.TurnosRules?.shiftKey(celda.turno || celda.turno_base, 'NORMAL') || 'empty';
    const def = window.TurnosRules?.definitions?.[shiftKey] || window.TurnosRules?.definitions?.empty || { adminStyle: '' };
    const replacementLine = celda.real && celda.real !== celda.titular
        ? `<div style="font-size:0.72rem; font-weight:700; color:#0f172a;">&rarr; ${escapeHtml(celda.real)}</div>`
        : '';
    const changeLine = !replacementLine && celda.cambio && celda.turno_base && celda.turno !== celda.turno_base
        ? `<div style="font-size:0.68rem; color:#64748b;">Base ${escapeHtml(celda.turno_base)}</div>`
        : '';

    return `
        <div title="${escapeHtml(window.buildPuestoCellTitle(celda))}" style="display:flex; flex-direction:column; gap:6px; min-height:82px; padding:10px 8px; border-radius:12px; background:#ffffff;">
            <div style="display:inline-flex; align-items:center; justify-content:center; padding:8px 6px; border-radius:10px; font-size:0.8rem; font-weight:800; ${def.adminStyle || 'background:#f8fafc; color:#1e293b; border:1px solid #e2e8f0;'}">
                ${escapeHtml(celda.turno || celda.turno_base || '-')}
            </div>
            <div style="font-size:0.73rem; line-height:1.25; color:#334155; font-weight:700;">
                ${escapeHtml(celda.titular || 'Sin titular')}${celda.incidencia ? ` <span style="color:#b45309;">(${escapeHtml(celda.incidencia)})</span>` : ''}
            </div>
            ${replacementLine}
            ${changeLine}
        </div>
    `;
};

window.getCelda = (puesto_id, fecha) => {
    const model = window._previewPuestosModels?.[puesto_id];
    if (!model?.getCelda) {
        return { turno: '', titular: '', real: '', incidencia: null, puesto_id, fecha };
    }
    return model.getCelda(puesto_id, fecha);
};

window.getTurnoEmpleado = (empleado_id, fecha) => {
    const models = new Set(Object.values(window._previewPuestosModels || {}));
    const resultados = [];
    for (const model of models) {
        if (!model?.getTurnoEmpleado) continue;
        const result = model.getTurnoEmpleado(empleado_id, fecha);
        if (!result) continue;
        if (result.conflicto) {
            resultados.push(...(result.detalles || []));
        } else {
            resultados.push(result);
        }
    }
    if (resultados.length > 1) {
        return {
            conflicto: true,
            empleado_id,
            fecha,
            detalles: resultados
        };
    }
    return resultados[0] || null;
};

window.detectarErrores = (previewModel) => {
    if (!previewModel) return [];

    const errores = [];
    const warnError = (detalle) => {
        errores.push(detalle);
    };

    const isGhostOrPlaceholder = (id) => {
        if (!id) return true;
        const norm = window.normalizeId(id);
        return norm.startsWith('_dup_') || norm.startsWith('#_dup_') || 
               norm.includes('vacante') || norm.includes('placeholder') || 
               norm.includes('sin asignar') || norm.includes('---') || norm.includes('___');
    };

    const employees = previewModel.getEmployees ? previewModel.getEmployees() : [];
    const fechas = Array.isArray(previewModel.dates) ? previewModel.dates : [];

    employees.forEach(employee => {
        if (isGhostOrPlaceholder(employee.employee_id)) return;
        fechas.forEach(fecha => {
            const turnoEmpleado = previewModel.getTurnoEmpleado(employee.employee_id, fecha);
            if (turnoEmpleado?.conflicto) {
                warnError({
                    tipo: 'doble_turno_mismo_dia',
                    empleado_id: employee.employee_id,
                    fecha,
                    detalles: turnoEmpleado.detalles
                });
            }
        });
    });

    previewModel.puestos.forEach(puesto => {
        fechas.forEach(fecha => {
            const celda = previewModel.getCelda(puesto.puesto_id, fecha);
            if (!celda) return;

            const realIdNorm = window.normalizeId(celda.real_id || celda.real);
            const titularIdNorm = window.normalizeId(celda.titular_id || celda.titular);

            // Ignorar completamente si es un registro fantasma o vacante
            if (isGhostOrPlaceholder(realIdNorm) || isGhostOrPlaceholder(titularIdNorm)) {
                return;
            }

            if (celda.incidencia && !celda.cobertura && (!realIdNorm || realIdNorm === titularIdNorm)) {
                warnError({
                    tipo: 'turno_sin_cubrir',
                    fecha,
                    puesto_id: puesto.puesto_id,
                    titular: celda.titular,
                    incidencia: celda.incidencia
                });
            }

            if (realIdNorm && realIdNorm !== titularIdNorm && !celda.incidencia) {
                warnError({
                    tipo: 'sustitucion_sin_incidencia',
                    fecha,
                    puesto_id: puesto.puesto_id,
                    titular: celda.titular,
                    real: celda.real
                });
            }

            // --- 5. REACTIVAR DETECCION DE ERROR REAL ---
            if (celda.incidencia && celda.turno && celda.turno !== celda.incidencia) {
                const empleadoKey = celda.titular_id || celda.titular || '';
                const fechaNormalizada = String(fecha || '').slice(0, 10);
                const resultadoResolver = empleadoKey && previewModel.getTurnoEmpleado
                    ? previewModel.getTurnoEmpleado(empleadoKey, fechaNormalizada)
                    : null;
                 warnError({
                    tipo: 'incidencia_sin_efecto',
                    fecha,
                    puesto_id: puesto.puesto_id,
                    titular: celda.titular,
                    empleadoKey,
                    fechaNormalizada,
                    incidencia: celda.incidencia,
                    turno: celda.turno,
                    turnoFinal: celda.turno,
                    eventoEncontrado: celda._incidencia?.event || celda._incidencia || celda._finalState || null,
                    resultadoResolver
                });
            }

        });
    });

    if (errores.length > 0) {
        console.groupCollapsed(`[VALIDACION] ${previewModel.hotel} - ${errores.length} errores`);
        console.table(errores.map(e => ({
            tipo: e.tipo,
            fecha: e.fecha,
            empleado: e.empleado || e.titular || e.empleado_id,
            incidencia: e.incidencia,
            turnoFinal: e.turnoFinal || e.turno_final || e.resultado?.turno || e.resultadoResolver?.turno,
            puesto_id: e.puesto_id
        })));
        errores.forEach(error => {
            const detalleLog = {
                tipo: error?.tipo || error?.code || 'desconocido',
                mensaje: error?.mensaje || error?.message || '',
                fecha: error?.fecha || null,
                empleado: error?.empleado || error?.titular || error?.empleado_id || null,
                puesto_id: error?.puesto_id || null,
                incidencia: error?.incidencia || null,
                turno: error?.turno || null,
                turnoFinal: error?.turnoFinal || error?.turno_final || error?.resultado?.turno || error?.resultadoResolver?.turno || null,
                origen: error?.origen || null,
                raw: error
            };
            console.error('[VALIDACION ERROR]', {
                tipo: detalleLog.tipo,
                mensaje: `fecha=${detalleLog.fecha || ''} empleado=${detalleLog.empleado || ''} incidencia=${detalleLog.incidencia || ''} turnoFinal=${detalleLog.turnoFinal || ''} puesto_id=${detalleLog.puesto_id || ''} empleadoKey=${error?.empleadoKey || ''} fechaNormalizada=${error?.fechaNormalizada || ''} evento=${error?.eventoEncontrado?.tipo || error?.eventoEncontrado?.sourceReason || ''} resultadoTurno=${error?.resultadoResolver?.turno || ''} resultadoIncidencia=${error?.resultadoResolver?.incidencia || ''}`,
                fecha: detalleLog.fecha,
                empleado: detalleLog.empleado,
                puesto_id: detalleLog.puesto_id,
                incidencia: detalleLog.incidencia,
                turnoFinal: detalleLog.turnoFinal,
                raw: error
            });
        });
        console.groupEnd();
    }

    return errores;
};

window.validarPreviewModel = (previewModel) => {
    if (!previewModel) return null;

    const resumen = {
        vacaciones: 0,
        sustituidos: 0,
        sustituyendo: 0,
        conflictos: 0,
        turnos_vacios: 0
    };

    const employees = previewModel.getEmployees ? previewModel.getEmployees() : [];
    const fechas = Array.isArray(previewModel.dates) ? previewModel.dates : [];

    employees.forEach(employee => {
        fechas.forEach(fecha => {
            const turnoEmpleado = previewModel.getTurnoEmpleado(employee.employee_id, fecha);
            if (!turnoEmpleado) {
                resumen.turnos_vacios++;
                return;
            }
            if (turnoEmpleado.conflicto) {
                resumen.conflictos++;
                return;
            }
            if (turnoEmpleado.incidencia === 'VAC') resumen.vacaciones++;
            if (turnoEmpleado.rol === 'sustituto') resumen.sustituyendo++;
            if (turnoEmpleado.cubierto_por) resumen.sustituidos++;
            if (!turnoEmpleado.turno && !turnoEmpleado.incidencia) resumen.turnos_vacios++;
        });
    });

    console.info('VALIDACION_PREVIEW:', previewModel.hotel, resumen);
    return resumen;
};

window.getTurnoEmpleadoLabel = (turnoEmpleado) => {
    if (!turnoEmpleado) return '-';
    if (turnoEmpleado.conflicto) return 'Conflicto';
    if (turnoEmpleado.incidencia === 'VAC') return 'Vacaciones';
    if (turnoEmpleado.incidencia === 'BAJA') return 'Baja';
    if (turnoEmpleado.incidencia === 'PERM') return 'Permiso';

    const key = window.TurnosRules?.shiftKey(turnoEmpleado.turno || '', 'NORMAL') || '';
    return window.TurnosRules?.definitions?.[key]?.label || turnoEmpleado.turno || '—';
};

window.renderEmpleadoRowHeader = (employee, { showVacationIcon = false, isCompact = false } = {}) => {
    const rawName = employee?.nombre || employee?.displayName || 'Empleado';
    if (rawName.includes('---') || rawName.includes('___')) return '';

    if (employee?.isVacante) {
        return `
        <div style="display:flex; flex-direction:column; gap:2px;">
            <span style="font-weight:800; color:#ef4444; font-size:0.82rem; line-height:1.3;">⚠️  VACANTE</span>
        </div>`;
    }

    const name = escapeHtml(window.formatDisplayName(rawName));
    const vacIcon = showVacationIcon && employee?.isOnVacationVisibleRange ? ' \u{1F3D6}\u{FE0F}' : '';
    
    if (employee?.isAbsentInformative) {
        return `
        <div style="display:flex; flex-direction:column; gap:2px; opacity:0.6;">
            <span style="font-weight:700; color:#64748b; font-size:0.82rem; line-height:1.3;">${name}${vacIcon}</span>
        </div>`;
    }

    const isExplicitRefuerzo = Boolean(employee?.isRefuerzo === true || employee?.origen === 'refuerzo' || employee?.payload?.tipo_modulo === 'refuerzo');
    
    // REGLA OBLIGATORIA: En Admin Preview NUNCA se muestran chips de noches/descansos.
    const showCounters = window.TurnosRules ? window.TurnosRules.shouldShowNightRestControls(employee, { view: 'admin-preview' }) : false;

    const supportBadge = isExplicitRefuerzo ? `<span style="display:inline-block;padding:2px 7px;border-radius:6px;background:#dbeafe;color:#2563eb;font-size:0.55rem;font-weight:700;margin-left:6px;">REFUERZO</span>` : '';
    const counterControls = showCounters ? `
        <div class="row-controls" style="display:flex; gap:6px; margin-top:4px;">
            <span class="control-chip" style="font-size:0.65rem; padding:1px 6px; border-radius:4px; background:#f1f5f9; color:#64748b; border:1px solid #e2e8f0;">🌙 0</span>
            <span class="control-chip" style="font-size:0.65rem; padding:1px 6px; border-radius:4px; background:#f1f5f9; color:#64748b; border:1px solid #e2e8f0;">D 0</span>
        </div>
    ` : '';

    return `
    <div style="display:flex; flex-direction:column; gap:2px;">
        <span style="font-weight:700; color:#0f172a; font-size:0.82rem; line-height:1.3;">${name}${vacIcon}${supportBadge}</span>
        ${counterControls}
    </div>`;
};

window.renderEmpleadoCell = (turnoEmpleado, { isCompact = false } = {}) => {
    if (!turnoEmpleado) return '<div class="preview-cell-empty"></div>';

    const normalizeEmptyCellLabel = (value) => {
        const raw = String(value || '').trim();
        if (!raw || raw === '-' || raw === '\u2014' || raw.includes('\u00c3\u00a2') || raw.includes('\u00ef\u00bf\u00bd')) return '\u2014';
        return window.fixMojibake ? window.fixMojibake(raw) : raw;
    };
    const turnoVisible = normalizeEmptyCellLabel(turnoEmpleado.incidencia || turnoEmpleado.turno || '');
    const hayCambio = Boolean(turnoEmpleado.cambio);

    // Capsule definitions (Shifts & Incidences)
    // NOTA: Las claves coinciden exactamente con las que devuelve TurnosRules.shiftKey (minúsculas)
    const capsuleStyles = {
        mn:   { bg: '#fef3c7', color: '#92400e', border: '#fcd34d', label: 'Mañana + Noche', icon: '☀️🌙' },
        v:    { bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc', label: 'Vacaciones', icon: '\u{1F3D6}\u{FE0F}' },
        b:    { bg: '#fee2e2', color: '#b91c1c', border: '#fca5a5', label: 'Baja', icon: '' },
        perm: { bg: '#ffedd5', color: '#9a3412', border: '#fdba74', label: 'Permiso', icon: '' },
        m:    { bg: '#dcfce7', color: '#166534', border: '#86efac', label: 'Mañana', icon: '' },
        t:    { bg: '#fef9c3', color: '#854d0e', border: '#fde047', label: 'Tarde', icon: '' },
        p:    { bg: '#ede9fe', color: '#5b21b6', border: '#c4b5fd', label: 'T/P', icon: '' },
        n:    { bg: '#dbeafe', color: '#1e40af', border: '#93c5fd', label: 'Noche', icon: '\u{1F319}' },
        d:    { bg: '#fee2e2', color: '#991b1b', border: '#fecaca', label: 'Descanso', icon: '' }
    };

    const sKey = window.TurnosRules?.shiftKey?.(turnoVisible, 'NORMAL') || String(turnoVisible);
    // sKey ya viene en minúsculas desde shiftKey — NO convertir a mayúsculas
    const styleKey = sKey.toLowerCase();
    const style = capsuleStyles[styleKey] || { bg: '#f8fafc', color: '#475569', border: '#e2e8f0', label: turnoVisible || '-', icon: '' };

    let cellTitle = window.TurnosRules?.cleanDuplicateHorarioTitle ? window.TurnosRules.cleanDuplicateHorarioTitle(turnoEmpleado?.title || '') : (turnoEmpleado?.title || '');
    const customHorario = turnoEmpleado?.horario || turnoEmpleado?.payload?.horario;
    if (customHorario) {
        const shiftName = style.label || turnoVisible || 'Turno';
        if (!cellTitle || cellTitle === 'Planificación base Excel') {
            cellTitle = `${shiftName}: ${customHorario}`;
        } else if (!(window.TurnosRules?.titleIncludesHorario ? window.TurnosRules.titleIncludesHorario(cellTitle, customHorario) : cellTitle.includes(customHorario))) {
            cellTitle += ` | Horario: ${customHorario}`;
        }
    } else if (styleKey === 'p' || String(turnoVisible).toLowerCase().includes('t/p') || String(turnoVisible).toLowerCase().includes('partido')) {
        const tpHorario = window.TurnosRules?.definitions?.p?.horario || '10:00 - 14:00 / 18:00 - 22:00';
        if (!cellTitle) {
            cellTitle = `Turno Partido: ${tpHorario}`;
        } else if (!cellTitle.includes('10:00') && !cellTitle.includes('Horario')) {
            cellTitle += ` | Horario: ${tpHorario}`;
        }
    }

    const titleAttribute = cellTitle ? `title="${escapeHtml(cellTitle)}"` : '';
    const cleanIcon = (icon) => {
        const fixed = window.fixMojibake ? window.fixMojibake(icon) : icon;
        return /[ÃÂâ]/.test(String(fixed || '')) ? '' : fixed;
    };

    if (isCompact) {
        // VISTA MENSUAL
        const labelText = style.label || turnoVisible || '-';
        const compactStyleIcon = cleanIcon(style.icon);
        const compactIcons = (compactStyleIcon ? ` ${compactStyleIcon}` : '') + (hayCambio ? ' \u{1F504}' : '');
        
        return `
        <div ${titleAttribute} style="display:flex; align-items:center; justify-content:center; padding:4px 2px; border-radius:6px; font-size:0.7rem; font-weight:700; min-height:45px; background:${style.bg}; color:${style.color}; border:1px solid rgba(0,0,0,0.05);">
            ${escapeHtml(labelText)}${compactIcons ? ` <span style="font-size:0.65rem;">${compactIcons}</span>` : ''}
        </div>`;
    } else {
        // VISTA SEMANAL
        let label = style.label || turnoVisible || '-';
        
        // CORRECCIÓN V12.5.16: Bloqueo de CT en render
        if (window.isInvalidLegacyChangeValue && window.isInvalidLegacyChangeValue(label)) {
            label = turnoEmpleado.turnoBase || '-';
            console.warn('[RENDER_GUARD_DEBUG] Bloqueado CT en render cell', { labelOriginal: style.label || turnoVisible });
        }

        const iconsToRender = new Set();
        if (cleanIcon(style.icon)) iconsToRender.add(cleanIcon(style.icon));
        if (cleanIcon(turnoEmpleado.icon)) iconsToRender.add(cleanIcon(turnoEmpleado.icon));
        if (Array.isArray(turnoEmpleado.icons)) {
            turnoEmpleado.icons.forEach(i => { const icon = cleanIcon(i); if (icon) iconsToRender.add(icon); });
        }
        
        if (hayCambio) iconsToRender.add('\u{1F504}');

        let iconHtml = '';
        iconsToRender.forEach(icon => {
            const isSync = icon === '\u{1F504}';
            iconHtml += ` <span style="margin-left:4px;${isSync ? 'color:initial !important;' : ''}">${icon}</span>`;
        });

        return `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; min-height:75px; gap:4px;">
            <span class="v-pill" ${titleAttribute} style="display:inline-flex; align-items:center; justify-content:center; padding:8px 16px; border-radius:999px; font-size:0.8rem; font-weight:800; background:${style.bg} !important; color:${style.color} !important; border:1px solid ${style.border} !important; box-shadow:0 1px 3px rgba(0,0,0,0.06); white-space:nowrap;">
                ${escapeHtml(label)}${iconHtml}
            </span>
        </div>`;
    }
};;

window.DateManager = {
    state: {
        currentDate: window.isoDate(new Date()),
        view: 'weekly'
    },

    init: function() {
        this.state.currentDate = window._previewDate || window.isoDate(new Date());
        this.state.view = window._previewMode || 'weekly';
        this.initPicker();
        this.updateUI();
    },

    updateUI: function() {
        const btnW = document.getElementById('btnViewWeekly');
        const btnM = document.getElementById('btnViewMonthly');
        if (btnW) btnW.classList.toggle('active', this.state.view === 'weekly');
        if (btnM) btnM.classList.toggle('active', this.state.view === 'monthly');
        
        window._previewMode = this.state.view;
        window._previewDate = this.state.currentDate;
    },

    prev: function() {
        const d = new Date(this.state.currentDate + 'T12:00:00');
        if (this.state.view === 'weekly') {
            d.setDate(d.getDate() - 7);
        } else {
            d.setMonth(d.getMonth() - 1, 1); // Ir al día 1 del mes anterior
        }
        this.state.currentDate = window.isoDate(d);
        this.syncAndRender();
    },

    next: function() {
        const d = new Date(this.state.currentDate + 'T12:00:00');
        if (this.state.view === 'weekly') {
            d.setDate(d.getDate() + 7);
        } else {
            d.setMonth(d.getMonth() + 1, 1); // Ir al día 1 del mes siguiente
        }
        this.state.currentDate = window.isoDate(d);
        this.syncAndRender();
    },

    today: function() {
        this.state.currentDate = window.isoDate(new Date());
        this.syncAndRender();
    },

    switchView: function(mode) {
        this.state.view = mode;
        this.updateUI();
        this.initPicker();
        window.renderPreview();
    },

    syncAndRender: function() {
        this.updateUI();
        if (window._fpInstance) window._fpInstance.setDate(this.state.currentDate, false);
        window.renderPreview();
    },

    initPicker: function() {
        const input = document.getElementById('datePicker');
        if (!input) return;
        if (window._fpInstance) window._fpInstance.destroy();
        const trigger = document.getElementById('datePickerTrigger');
        input.style.position = 'absolute';
        input.style.visibility = 'visible';
        input.style.opacity = '0';
        input.style.width = '1px';
        input.style.height = '1px';
        input.style.pointerEvents = 'none';

        const config = {
            locale: 'es',
            dateFormat: 'Y-m-d',
            defaultDate: this.state.currentDate,
            positionElement: trigger || input,
            onChange: (selectedDates) => {
                if (selectedDates.length) {
                    this.state.currentDate = window.isoDate(selectedDates[0]);
                    this.syncAndRender();
                }
            }
        };

        if (this.state.view === 'monthly') {
            config.plugins = [new monthSelectPlugin({ shorthand: true, dateFormat: "Y-m", altFormat: "F Y" })];
        }

        window._fpInstance = flatpickr(input, config);
    },

    openPicker: function() {
        this.initPicker();
        if (window._fpInstance) window._fpInstance.setDate(this.state.currentDate, false);
        if (window._fpInstance) window._fpInstance.open();
    }
};

window.renderPreview = async () => {
    const display = document.getElementById('dateDisplay');
    const monthNames = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

    const area = $('#previewContent');
    if (!area) return;

    // Asegurar carga del mapa de orden V9
    await window.loadV9ExcelOrderMap();
    
    const hotelSel = $('#prevHotel')?.value || 'all';
    const isWeekly = window._previewMode === 'weekly';
        const rawDate = window._previewDate || window.isoDate(new Date());
        const rawMonth = window._previewDate.substring(0,7);

    area.innerHTML = `<div style="padding:4rem; text-align:center; opacity:0.5;"><i class="fas fa-spinner fa-spin"></i> Cargando cuadrantes...</div>`;

    try {
        window._previewPuestosModels = Object.create(null);
        // TAREA CODEX: Cachear el resultado final para publicación exacta
        window._lastRenderedPreviewSnapshotSource = {
            semana_inicio: '',
            semana_fin: '',
            revision: window._previewCacheRevision,
            hotelName: hotelSel,
            hoteles: []
        };
        let start, end;
        if (isWeekly) {
            const base = new Date(rawDate + 'T12:00:00');
            start = window.getMonday(base);
            end = new Date(start);
            end.setDate(start.getDate() + 6);
            
            if (display) {
                const fmt = (d) => {
                    const dd = d.getDate().toString().padStart(2, '0');
                    const mm = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"][d.getMonth()];
                    return `${dd} de ${mm}`;
                };
                display.textContent = `${fmt(start)} — ${fmt(end)} ${end.getFullYear()}`;
            }
        } else {
            const [y, m] = rawMonth.split('-').map(Number);
            start = new Date(y, m - 1, 1);
            if (display) display.textContent = `${monthNames[start.getMonth()]} ${start.getFullYear()}`;

            end = new Date(y, m, 0);
        }

        const startISO = window.isoDate(start);
        const endISO = window.isoDate(end);
        
        window._lastRenderedPreviewSnapshotSource.semana_inicio = startISO;
        window._lastRenderedPreviewSnapshotSource.semana_fin = endISO;

        // Cargar eventos con rango extendido Â±90 días para capturar periodos largos
        // (ej. VAC Cristina 20/04–03/05 debe estar visible al ver semana 20/04 O 27/04)
        const extStart = new Date(start); extStart.setDate(extStart.getDate() - 90);
        const extEnd   = new Date(end);   extEnd.setDate(extEnd.getDate() + 90);
        const extStartISO = window.isoDate(extStart);
        const extEndISO   = window.isoDate(extEnd);

        let { rows: data } = await window.TurnosDB.fetchRangoCalculado(startISO, endISO);
        // Fetch de eventos con ventana ampliada para no perder periodos VAC/BAJA largos
        const eventosAmpliados = await window.TurnosDB.fetchEventos(extStartISO, extEndISO);
        const eventos = eventosAmpliados;

        // Guardar como global para que ficha, dashboard y módulos secundarios lo usen
        window.eventosGlobales = eventosAmpliados;
        window.eventosActivos  = eventosAmpliados; // compatibilidad con código anterior

        if (window.DEBUG_MODE === true) {
            console.log('[GLOBAL EVENTOS]', window.eventosGlobales?.length);
            console.log('[ACTIVOS EVENTOS]', window.eventosActivos?.length);
            console.log('[EVENTOS CRISTINA]', (window.eventosGlobales || []).filter(e =>
                JSON.stringify(e).toLowerCase().includes('cristina')
            ));
            console.log('[EVENTOS VAC]', (window.eventosGlobales || []).filter(e =>
                String(e.tipo || '').toUpperCase().includes('vac')
            ));
        }

        const hotels = await window.TurnosDB.getHotels();
        const profiles = await window.TurnosDB.getEmpleados();
        const excelSource = await window.loadAdminExcelSourceRows();
        
        // [CAMBIOS_PANEL_DEBUG load]
        const approvedChanges = (eventos || []).filter(ev => {
            const t = window.normalizeTipo ? window.normalizeTipo(ev.tipo) : String(ev.tipo || '').toUpperCase();
            const s = (ev.estado || 'activo').toLowerCase();
            return (t === 'CAMBIO_TURNO' || t === 'INTERCAMBIO_TURNO') && (s === 'activo' || s === 'aprobado');
        });
        
        if (startISO === '2026-04-13') {
            console.log('[CAMBIOS_PANEL_DEBUG load]', {
                semana: "2026-04-13",
                hotel: hotelSel,
                totalCambiosAprobados: approvedChanges.length,
                cambios: approvedChanges
            });
        }
        
        const hotelsToRender = hotelSel === 'all' ? hotels : [hotelSel];
        area.innerHTML = '';

        const columns = [];
        let curr = new Date(start);
        while (curr <= end) {
            const iso = window.isoDate(curr);
            columns.push({
                date: iso,
                dayName: ['DOM','LUN','MAR','MIE','JUE','VIE','SAB'][curr.getDay()],
                dayDisplay: window.fmtDateLegacy(iso)
            });
            curr.setDate(curr.getDate() + 1);
        }

        for (const hName of hotelsToRender) {
            const hotelSourceRows = (excelSource[hName] || []).filter(row => {
                if (!row?.weekStart) return false;
                const rowEnd = window.addIsoDays(row.weekStart, 6);
                return row.weekStart <= endISO && rowEnd >= startISO;
            });

            // --- TAREA CODEX: GENERAR SOURCE ROWS SINTÉTICOS SI NO HAY EXCEL ---
            // Si no hay filas de Excel para esta semana/hotel, pero hay datos en Supabase,
            // creamos filas virtuales para que el motor pueda renderizar.
            if (hotelSourceRows.length === 0 && data && data.length > 0) {
                const hotelData = data.filter(r => r.hotel_id === hName);
                if (hotelData.length > 0) {
                    const empsFromTurnos = hotelData.map(r => r.empleado_id);
                    const empsFromEvents = (eventos || []).filter(ev => {
                        if (window.normalizeEstado && window.normalizeEstado(ev.estado) === 'anulado') return false;
                        if (window.eventoPerteneceAHotel && !window.eventoPerteneceAHotel(ev, hName)) return false;
                        const evStart = window.normalizeDate ? window.normalizeDate(ev.fecha_inicio) : (ev.fecha_inicio || '');
                        const evEnd = window.normalizeDate ? window.normalizeDate(ev.fecha_fin || ev.fecha_inicio) : (ev.fecha_fin || ev.fecha_inicio || '');
                        return evStart <= endISO && evEnd >= startISO;
                    }).map(ev => ev.empleado_id || ev.titular_id || ev.participante_a || ev.empleado).filter(Boolean);

                    const empsInHotel = [...new Set([...empsFromTurnos, ...empsFromEvents])].filter(empId => {
                        const normEmp = window.normalizeId ? window.normalizeId(empId) : String(empId || '').toLowerCase();
                        const hasTurnos = hotelData.some(r => (window.normalizeId ? window.normalizeId(r.empleado_id) : String(r.empleado_id || '').toLowerCase()) === normEmp);
                        if (hasTurnos) return true;
                        // Si no tiene turnos directos, solo incluir si tiene una ausencia relevante en este hotel (VAC/BAJA/PERM)
                        const hasRelevantEvent = (eventos || []).some(ev => {
                            if (window.normalizeEstado && window.normalizeEstado(ev.estado) === 'anulado') return false;
                            if (window.eventoPerteneceAHotel && !window.eventoPerteneceAHotel(ev, hName)) return false;
                            const evStart = window.normalizeDate ? window.normalizeDate(ev.fecha_inicio) : (ev.fecha_inicio || '');
                            const evEnd = window.normalizeDate ? window.normalizeDate(ev.fecha_fin || ev.fecha_inicio) : (ev.fecha_fin || ev.fecha_inicio || '');
                            if (!(evStart <= endISO && evEnd >= startISO)) return false;
                            const t = window.normalizeTipo ? window.normalizeTipo(ev.tipo) : String(ev.tipo || '').toUpperCase();
                            if (!['VAC', 'BAJA', 'PERM', 'PERMISO', 'FORMACION'].includes(t) && !window.isOtraAusencia?.(ev)) return false;
                            const tId = window.normalizeId ? window.normalizeId(ev.empleado_id || ev.titular_id) : String(ev.empleado_id || '').toLowerCase();
                            return tId === normEmp;
                        });
                        if (hasRelevantEvent) return true;
                        if (startISO < '2026-10-26') {
                            const p = (profiles || []).find(prof => {
                                const nId = window.normalizeId ? window.normalizeId(prof.id) : String(prof.id || '').toLowerCase();
                                const nNom = window.normalizeId ? window.normalizeId(prof.nombre) : String(prof.nombre || '').toLowerCase();
                                const nInt = window.normalizeId ? window.normalizeId(prof.id_interno) : String(prof.id_interno || '').toLowerCase();
                                return nId === normEmp || nNom === normEmp || nInt === normEmp;
                            });
                            if (p) {
                                const pHotel = window.normalizeId ? window.normalizeId(p.hotel_id) : String(p.hotel_id || '').toLowerCase();
                                const curHotel = window.normalizeId ? window.normalizeId(hName) : String(hName || '').toLowerCase();
                                if (pHotel === curHotel) return true;
                            }
                            return false;
                        }
                        const p = (profiles || []).find(prof => {
                            const nId = window.normalizeId ? window.normalizeId(prof.id) : String(prof.id || '').toLowerCase();
                            const nNom = window.normalizeId ? window.normalizeId(prof.nombre) : String(prof.nombre || '').toLowerCase();
                            const nInt = window.normalizeId ? window.normalizeId(prof.id_interno) : String(prof.id_interno || '').toLowerCase();
                            return nId === normEmp || nNom === normEmp || nInt === normEmp;
                        });
                        if (p) {
                            const pHotel = window.normalizeId ? window.normalizeId(p.hotel_id) : String(p.hotel_id || '').toLowerCase();
                            const curHotel = window.normalizeId ? window.normalizeId(hName) : String(hName || '').toLowerCase();
                            if (pHotel && pHotel !== curHotel) {
                                const asignados = String(p.hoteles_asignados || '').toLowerCase();
                                if (!asignados.includes(curHotel)) return false;
                            }
                        }
                        return true;
                    });
                    empsInHotel.forEach((empId, idx) => {
                        const empProfile = (profiles || []).find(p => p.id === empId || p.nombre === empId || p.id_interno === empId);
                        const norm = window.normalizeId || ((v) => String(v || '').trim().toLowerCase());
                        const empAliases = new Set([
                            norm(empId),
                            norm(empProfile?.id),
                            norm(empProfile?.nombre),
                            norm(empProfile?.id_interno),
                            norm(empProfile?.uuid)
                        ].filter(Boolean));
                        const row = {
                            empleadoId: empId,
                            displayName: empProfile?.nombre || empId,
                            rowIndex: empProfile?.orden ?? empProfile?.display_order ?? empProfile?.sort_order ?? 999,
                            weekStart: startISO,
                            values: columns.map(c => {
                                const found = hotelData.find(r => r.fecha === c.date && empAliases.has(norm(r.empleado_id)));
                                return found ? found.turno : null;
                            })
                        };
                        hotelSourceRows.push(row);
                    });
                }
            }

            const previewModel = window.createPuestosPreviewModel({
                hotel: hName,
                dates: columns.map(c => c.date),
                sourceRows: hotelSourceRows,
                rows: data.filter(r => !r.hotel_id || window.normalizeId(r.hotel_id) === window.normalizeId(hName)),
                allRows: data,
                eventos,
                employees: profiles
            });

            window.empleadosGlobales = profiles;

            previewModel.puestos.forEach(puesto => {
                window._previewPuestosModels[puesto.puesto_id] = previewModel;
            });
            window.detectarErrores(previewModel);
            window.validarPreviewModel(previewModel);

            if (previewModel.puestos.length === 0) continue;
            const viewType = isWeekly ? 'weekly' : 'monthly';
            const employeesToRender = previewModel.getEmployees(viewType);
            
            // DEDUPLICACIÓN DE SEGURIDAD (Si Admin no lo muestra duplicado, nosotros tampoco)
            const seenEmps = new Set();
            const deduplicatedList = [];
            employeesToRender.forEach(emp => {
                const key = emp.employee_id;
                const rawName = String(emp.nombre || emp.displayName || emp.employee_id || '').trim();
                // Ignorar filas separadoras o de relleno
                if (rawName.includes('---') || rawName.includes('___') || rawName === '' || rawName.toLowerCase() === 'undefined' || rawName.toLowerCase() === 'null') {
                    return;
                }

                if (/^#?_dup_/i.test(rawName) || /^#?_dup_/i.test(key)) {
                    return;
                }

                // Ocultar empleados que no tengan turnos ni ausencias en las columnas visibles
                const hasVisibleActivity = columns.some(c => {
                    const resolved = previewModel.getTurnoEmpleado(emp.employee_id, c.date);
                    if (!resolved) return false;
                    if (resolved.incidencia || resolved.isAbsent) return true;
                    const t = String(resolved.turno || resolved.turnoFinal || '').trim();
                    return t && t !== '—' && t !== '-' && t !== '\u2014';
                });
                if (!hasVisibleActivity && !emp.isAbsentInformative && emp.rowType !== 'ausencia_informativa') {
                    return;
                }

                if (!seenEmps.has(key)) {
                    seenEmps.add(key);
                    deduplicatedList.push(emp);
                }
            });

            if (!deduplicatedList.length) continue;

            // ORDEN MANUAL PERSONALIZADO (▲/▼)
            const manualOrderKey = 'admin_custom_order_' + hName + '_' + startISO;
            let manualOrder = null;
            try {
                const rawCustom = localStorage.getItem(manualOrderKey);
                if (rawCustom) manualOrder = JSON.parse(rawCustom);
            } catch (_) {}

            if (Array.isArray(manualOrder) && manualOrder.length > 0) {
                deduplicatedList.sort((a, b) => {
                    const isAbsA = a.rowType === 'ausencia_informativa' || a.isAbsentInformative ? 1 : 0;
                    const isAbsB = b.rowType === 'ausencia_informativa' || b.isAbsentInformative ? 1 : 0;
                    if (isAbsA !== isAbsB) return isAbsA - isAbsB;

                    const idxA = window.findManualOrderIndex ? window.findManualOrderIndex(manualOrder, a) : -1;
                    const idxB = window.findManualOrderIndex ? window.findManualOrderIndex(manualOrder, b) : -1;
                    const posA = idxA !== -1 ? idxA : 999;
                    const posB = idxB !== -1 ? idxB : 999;
                    if (posA !== posB) return posA - posB;
                    return (a.puestoOrden || 0) - (b.puestoOrden || 0);
                });
                deduplicatedList.forEach((emp, i) => {
                    emp.puestoOrden = (emp.rowType === 'ausencia_informativa' || emp.isAbsentInformative ? 1000 : 100) + i;
                    emp.orden = emp.puestoOrden;
                });
            }

            // TAREA CODEX: Cachear el resultado final para publicación exacta
            const hotelSnapshot = {
                hotel: hName,
                empleados: deduplicatedList.map((employee, idx) => {
                    const daysMap = {};
                    columns.forEach(c => {
                        const resolved = previewModel.getTurnoEmpleado(employee.employee_id, c.date);
                        const visual = window.TurnosRules ? window.TurnosRules.describeCell(resolved) : { label: resolved.turno, icons: resolved.icons || [] };
                        
                        // B4 FIX: Garantizar códigos canónicos para ausencias en el cache
                        const absCode = resolved.incidencia
                            ? (resolved.incidencia === 'PERMISO' ? 'PERM'
                               : resolved.incidencia === 'FORMACION' ? 'FORM'
                               : resolved.incidencia === 'BAJA' ? 'BAJA'
                               : resolved.incidencia === 'VAC' ? 'VAC'
                               : resolved.incidencia)
                            : null;

                        const icons = [...new Set([
                            ...(visual.icon ? [visual.icon] : (resolved.icon ? [resolved.icon] : [])),
                            ...((resolved.cambio || resolved.intercambio) ? ['\u{1F504}'] : [])
                        ])];

                        daysMap[c.date] = {
                            label: visual.label || absCode || resolved.turno || '',
                            code: absCode || resolved.turno || '',
                            icons: icons,
                            estado: (resolved.isAbsent || resolved.incidencia) ? 'ausente' : 'operativo',
                            origen: resolved.incidencia || resolved.origen || 'base',
                            titular_cubierto: resolved.titular || null,
                            sustituto: resolved.sustituidoPor || null,
                            changed: !!resolved.cambio,
                            horario: resolved.horario || visual.horario || null,
                            title: visual.title || resolved.title || ''
                        };
                    });
                    return {
                        nombre: employee.nombre || employee.employee_id,
                        nombreVisible: employee.nombreVisible || employee.displayName || employee.nombre || employee.employee_id,
                        empleado_id: employee.employee_id,
                        rowType: employee.rowType || (employee.isAbsentInformative ? 'ausencia_informativa' : 'operativo'),
                        isAbsentInformative: !!employee.isAbsentInformative,
                        // ORDEN: usar puestoOrden del modelo (Excel map), nunca idx secuencial
                        orden: employee.puestoOrden || (idx + 1),
                        tipo: employee.tipoPersonal || employee.tipo || 'fijo',
                        tipo_personal: employee.tipoPersonal || employee.tipo || 'fijo',
                        excludeCounters: (
                            (String(employee.tipoPersonal || employee.tipo || '').toLowerCase().includes('apoyo') ||
                            String(employee.tipoPersonal || employee.tipo || '').toLowerCase().includes('ocasional')) && !['natalio', 'diana', 'emp-0006', 'emp-0009'].includes(String(employee.employee_id || employee.id || employee.nombre || '').toLowerCase().trim())
                        ),
                        hasVacationInVisibleRange: Object.values(daysMap).some(d => d.code === 'VAC' || d.origen === 'VAC'),
                        hasBajaInVisibleRange: Object.values(daysMap).some(d => (d.code || d.type || '').includes('BAJA') || (d.code || d.type || '').includes('IT')),
                        hasPermisoInVisibleRange: Object.values(daysMap).some(d => (d.code || d.type || '').includes('PERM')),
                        dias: daysMap
                    };
                })
            };
            window._lastRenderedPreviewSnapshotSource.hoteles.push(hotelSnapshot);
            window._lastRenderedEmployees = window._lastRenderedEmployees || {};
            window._lastRenderedEmployees[hName + '_' + startISO] = deduplicatedList.map(e => ({
                empleado_id: e.employee_id,
                nombre: e.nombre || e.employee_id,
                nombreVisible: e.nombreVisible || e.displayName || e.nombre || e.employee_id,
                rowType: e.rowType || (e.isAbsentInformative ? 'ausencia_informativa' : 'operativo'),
                isAbsentInformative: !!e.isAbsentInformative
            }));

            const renderEmployeeTable = true;

            if (renderEmployeeTable) {
                const isWeekly = (new Date(endISO) - new Date(startISO)) < (8 * 24 * 60 * 60 * 1000);
                const tableClass = isWeekly ? 'preview-table-premium' : 'preview-table-compact';
                const thWidth = isWeekly ? '175px' : '160px';
                const thPadding = isWeekly ? '10px 14px' : '8px 10px';
                const cellPadding = isWeekly ? '6px 4px' : '4px';
                const minColWidth = isWeekly ? '110px' : '85px';

                const hotelSection = document.createElement('div');
                hotelSection.innerHTML = `
                <div class="glass-panel" style="margin-bottom:3rem; padding:0; overflow:hidden; border:1px solid #e2e8f0; background:white; border-radius:16px;">
                    <div style="padding:18px 25px; border-bottom:1px solid #f1f5f9; display:flex; align-items:center; gap:15px; background:#f8fafc;">
                        <img src="${hName.toLowerCase().includes('guadiana') ? 'guadiana logo.jpg' : 'cumbria logo.jpg'}" style="width:38px; height:38px; object-fit:contain;">
                        <h2 style="margin:0; font-size:1.1rem; color:#1e293b; font-weight:800;">${hName} <span style="color:#94a3b8; font-size:0.85rem;">${isWeekly ? `Semana ${window.fmtDateLegacy(startISO)}` : `${window.fmtDateLegacy(startISO)} - ${window.fmtDateLegacy(endISO)}`}</span></h2>
                    </div>
                    <div style="overflow-x:auto;">
                        <table class="${tableClass}" data-hotel="${escapeHtml(hName)}" data-week="${startISO}" style="width:100%; border-collapse:collapse;">
                            <thead>
                                <tr style="background:#f8fafc;">
                                    <th style="padding:${thPadding}; text-align:left; border-bottom:1px solid #f1f5f9; width:${thWidth}; color:#64748b; font-size:0.7rem; text-transform:uppercase; position:sticky; left:0; background:#f8fafc; z-index:10; border-right:1px solid #f1f5f9;">Empleado</th>
                                    ${columns.map(c => {
                                        const isWeekend = c.dayName === 'SAB' || c.dayName === 'DOM';
                                        const bg = (!isWeekly && isWeekend) ? '#f1f5f9' : '#f8fafc';
                                        return `<th style="padding:12px; border-bottom:1px solid #f1f5f9; text-align:center; min-width:${minColWidth}; border-left:1px solid #f1f5f9; background:${bg};"><div style="font-size:0.65rem; color:#94a3b8;">${c.dayName}</div><div style="font-size:0.75rem; font-weight:600;">${c.dayDisplay.toLowerCase()}</div></th>`;
                                    }).join('')}
                                </tr>
                            </thead>
                            <tbody>
                                ${deduplicatedList.map((employee, empIdx) => `
                                    <tr data-emp-idx="${empIdx}" data-emp-id="${escapeHtml(employee.employee_id)}" data-emp-name="${escapeHtml(employee.nombreVisible || employee.displayName || employee.nombre || employee.employee_id)}" data-is-abs="${employee.rowType === 'ausencia_informativa' || employee.isAbsentInformative ? '1' : '0'}" style="border-bottom:1px solid #f1f5f9;">
                                        <td style="padding:${isWeekly ? '10px 16px' : '8px 15px'}; background:white; position:sticky; left:0; z-index:5; border-right:1px solid #f1f5f9;">
                                            <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
                                                <div style="flex:1;">${window.renderEmpleadoRowHeader(employee, { showVacationIcon: true, isCompact: !isWeekly })}</div>
                                                ${isWeekly && !employee.isAbsentInformative ? `
                                                <div style="display:flex; flex-direction:column; gap:2px; opacity:0.85;">
                                                    <button type="button" title="Subir posición" onclick="window.movePreviewRow('${escapeHtml(hName)}', '${startISO}', ${empIdx}, -1)" style="border:1px solid #cbd5e1; background:#f1f5f9; color:#1e293b; width:20px; height:18px; border-radius:3px; cursor:pointer; font-size:10px; font-weight:800; line-height:1; display:flex; align-items:center; justify-content:center; padding:0;">▲</button>
                                                    <button type="button" title="Bajar posición" onclick="window.movePreviewRow('${escapeHtml(hName)}', '${startISO}', ${empIdx}, 1)" style="border:1px solid #cbd5e1; background:#f1f5f9; color:#1e293b; width:20px; height:18px; border-radius:3px; cursor:pointer; font-size:10px; font-weight:800; line-height:1; display:flex; align-items:center; justify-content:center; padding:0;">▼</button>
                                                </div>` : ''}
                                            </div>
                                        </td>
                                        ${columns.map(c => {
                                            const isWeekend = c.dayName === 'SAB' || c.dayName === 'DOM';
                                            const bg = (!isWeekly && isWeekend) ? 'rgba(0,0,0,0.02)' : 'transparent';
                                            return `<td style="padding:${cellPadding}; text-align:center; border-left:1px solid #f1f5f9; background:${bg};">${window.renderEmpleadoCell(previewModel.getTurnoEmpleado(employee.employee_id, c.date), { isCompact: !isWeekly })}</td>`;
                                        }).join('')}
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>`;
                area.appendChild(hotelSection);
            } else {
                // Monthly Calendar logic (Engine V3 enabled)
                const hotelSection = document.createElement('div');
                hotelSection.className = 'hotel-calendar-view';
                hotelSection.style.marginBottom = '2.5rem';

                const rosterDates = columns.map(c => c.date);
                const rosterGrid = window.TurnosEngine.buildRosterGrid({
                    rows: data,
                    events: eventos,
                    employees: profiles,
                    dates: rosterDates,
                    hotel: hName,
                    sourceRows: [] // El mensual no suele tener orden de Excel, pero se podría cargar
                });

                const firstDay = new Date(columns[0].date + 'T12:00:00');
                const startDow = firstDay.getDay() === 0 ? 7 : firstDay.getDay(); 
                const cells = [];
                for (let i = 1; i < startDow; i++) cells.push('<div class="cal2-cell cal2-empty"></div>');

                rosterDates.forEach((dateKey) => {
                    const groups = { M: [], T: [], N: [], D: [], ABS: [] };
                    
                    previewModel.puestos.forEach(puesto => {
                        const celda = previewModel.getCelda(puesto.puesto_id, dateKey);
                        const shiftKey = window.TurnosRules?.shiftKey(celda.turno || celda.turno_base, 'NORMAL') || '';
                        const displayName = String(celda.real || celda.titular || puesto.excelLabel || puesto.label).split(' ')[0];
                        const title = `${puesto.label} · ${celda.titular || 'Sin titular'}${celda.real && celda.real !== celda.titular ? ` -> ${celda.real}` : ''}`;

                        if (celda.incidencia) {
                            const absClass = celda.incidencia === 'VAC' ? 'vac' : (celda.incidencia === 'BAJA' ? 'b' : 'p');
                            const absIcon = celda.incidencia === 'VAC' ? 'V' : (celda.incidencia === 'BAJA' ? 'B' : 'P');
                            groups.ABS.push({
                                name: String(celda.titular || puesto.excelLabel || puesto.label).split(' ')[0],
                                icon: absIcon,
                                cls: absClass,
                                title
                            });
                        }

                        if (shiftKey === 'm') groups.M.push({ name: displayName, title, icon: '' });
                        else if (shiftKey === 't') groups.T.push({ name: displayName, title, icon: '' });
                        else if (shiftKey === 'n') groups.N.push({ name: displayName, title, icon: '' });
                        else if (shiftKey === 'd') groups.D.push({ name: displayName, title, icon: '' });
                    });

                    const badge = (list, cls, defaultIcon) => {
                        if (!list.length) return '';
                        const names = list.map(item => `<span title="${escapeHtml(item.title || '')}">${escapeHtml(item.name)}${item.icon === '-x' ? '-x' : ''}</span>`).join(' · ');
                        return `<div class="cal2-group cal2-${cls}"><span class="cal2-icon">${defaultIcon}</span><span class="cal2-names">${names}</span></div>`;
                    };

                    cells.push(`<div class="cal2-cell">
                        <div class="cal2-daynum">${new Date(dateKey + 'T12:00:00').getDate()}</div>
                        <div class="cal2-content">
                            ${badge(groups.M,'m','M')}
                            ${badge(groups.T,'t','T')}
                            ${badge(groups.N,'n','N')}
                            ${badge(groups.D,'d','D')}
                            ${groups.ABS.map(a => `<div class="cal2-group cal2-${a.cls}" title="${escapeHtml(a.title || '')}"><span class="cal2-icon">${a.icon}</span><span class="cal2-names">${a.name}</span></div>`).join('')}
                        </div>
                    </div>`);
                });

                const lastDate = new Date(rosterDates[rosterDates.length - 1] + 'T12:00:00');
                const endDow = lastDate.getDay() || 7;
                for (let i = endDow; i < 7; i++) cells.push('<div class="cal2-cell cal2-empty"></div>');

                hotelSection.innerHTML = `<div style="background:white; border-radius:18px; overflow:hidden; border:1px solid #e8ecf0;">
                    <div style="padding:15px 20px; background:#f8fafc; border-bottom:1px solid #e4e9f0; font-weight:800; display:flex; justify-content:space-between; align-items:center;">
                        <span>${hName}</span>
                        <span style="font-size:0.75rem; color:#94a3b8; font-weight:400;">Resolución Motor V3</span>
                    </div>
                    <div class="cal2-header"><div>LUN</div><div>MAR</div><div>MIE</div><div>JUE</div><div>VIE</div><div>SÃB</div><div>DOM</div></div>
                    <div class="cal2-grid">${cells.join('')}</div>
                </div>`;
                area.appendChild(hotelSection);
            }
        }
    } catch (err) {
        area.innerHTML = `<div style="padding:2rem; color:red;">Error: ${err.message}</div>`;
    }
};

// ==========================================
// 4. EDITOR MODAL
// ==========================================
window.abrirEditorRapido = (empleadoId, fecha, cellEl) => {
    let modal = document.getElementById('quickEditModal');
    if(modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'quickEditModal';
    modal.style = `position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:var(--surface); padding:25px; border-radius:15px; box-shadow:0 10px 50px rgba(0,0,0,0.6); z-index:9999; border:1px solid var(--border); min-width:300px;`;
    modal.innerHTML = `
        <h3 style="margin:0 0 10px 0; text-align:center;">Editar turno</h3>
        <p style="margin:0 0 15px 0; text-align:center; color:var(--text-dim);"><b>${empleadoId}</b> &bull; ${fecha}</p>
        <input type="text" id="quickTurno" placeholder="Ej: M, T, N" class="search-input" style="text-align:center; margin-bottom:15px; font-size:1.2rem; font-weight:bold;">
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
            <button class="btn" onclick="window.seleccionarTipo('${empleadoId}','${fecha}','VAC')">VAC</button>
            <button class="btn" onclick="window.seleccionarTipo('${empleadoId}','${fecha}','BAJA')">BAJA</button>
            <button class="btn" onclick="window.seleccionarTipo('${empleadoId}','${fecha}','PERM')">PERM</button>
            <button class="btn" onclick="window.seleccionarTipo('${empleadoId}','${fecha}','CT')">CT</button>
            <button class="btn active" style="grid-column: span 2; background:var(--accent); color:white;" onclick="window.seleccionarTipo('${empleadoId}','${fecha}','NORMAL')">Guardar</button>
        </div>
        <button class="btn" style="background:transparent; color:var(--text-dim); margin-top:10px; width:100%;" onclick="document.getElementById('quickEditModal').remove()">Cancelar</button>
    `;
    document.body.appendChild(modal);
    document.getElementById('quickTurno').focus();
};

window.seleccionarTipo = async (empleadoId, fecha, tipo) => {
    const turno = document.getElementById('quickTurno').value;
    const hotel = $('#prevHotel')?.value || 'DEFAULT';
    try {
        await window.TurnosDB.upsertTurno(empleadoId, fecha, turno, tipo, hotel);
        document.getElementById('quickEditModal').remove();
        window.renderPreview();
    } catch (e) { alert(e.message); }
};

// ==========================================
// 5. BOOTSTRAP
// ==========================================
document.addEventListener('DOMContentLoaded', async () => {
    if (!window.TurnosDB) {
        console.error('[ADMIN ERROR] El motor de datos (TurnosDB) no ha cargado correctamente. Revisa la consola para errores de sintaxis en supabase-dao.js.');
        return;
    }
    window._fpWeek = flatpickr("#prevWeekDate", { dateFormat: "Y-m-d", defaultDate: "today", locale: "es", onChange: () => window.renderPreview() });
    window._fpMonth = flatpickr("#prevMonth", { dateFormat: "Y-m", defaultDate: new Date(), locale: "es", plugins: [new monthSelectPlugin({ shorthand: true, dateFormat: "Y-m" })], onChange: () => window.renderPreview() });
    const hotels = await window.TurnosDB.getHotels();
    const sel = $('#prevHotel');
    if (sel) sel.innerHTML = `<option value="all">TODOS LOS HOTELES</option>` + hotels.map(h => `<option value="${h}">${h}</option>`).join('');
    const excelSel = $('#excelHotel');
    if (excelSel) excelSel.innerHTML = `<option value="all">Filtro por Hotel: Ver Todos</option>` + hotels.map(h => `<option value="${h}">${h}</option>`).join('');
    const excelMonth = $('#excelMonth');
    if (excelMonth && !excelMonth.value) excelMonth.value = (window.isoDate(new Date()) || '').slice(0, 7);

    // Carga perezosa: renderizar de inmediato el Dashboard sin esperar ni cargar vistas ocultas
    const activeSection = document.querySelector('.section.active');
    if (!activeSection || activeSection.id === 'section-home') {
        if (window.renderDashboard) window.renderDashboard();
    }
});

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

// ==========================================
// DIAGNOSTICO VAC - llamar desde consola o con DEBUG_MODE=true
// ==========================================
window.debugVacCristina = (fechaTest = '2026-04-20') => {
    const eventos = window.eventosActivos || [];

    const todosCristina = eventos.filter(e =>
        JSON.stringify(e).toLowerCase().includes('cristina')
    );
    const todosVAC = eventos.filter(e =>
        String(e.tipo || '').toUpperCase().includes('VAC')
    );
    const todosCumbria = eventos.filter(e =>
        JSON.stringify(e).toLowerCase().includes('cumbria')
    );

    console.group('[VAC DEBUG DIAGNOSTICO]');
    console.log('[VAC DEBUG TODOS EVENTOS] Total:', eventos.length);
    console.log('[VAC DEBUG CRISTINA]', todosCristina);
    console.log('[VAC DEBUG TIPO VAC]', todosVAC);
    console.log('[VAC DEBUG CUMBRIA]', todosCumbria);
    console.groupEnd();

    // Test directo del motor para Cristina
    if (window.resolveEmployeeDay) {
        const profile = (window.empleadosGlobales || []).find(e =>
            window.normalizeId(e.id || '').includes('cristina') ||
            window.normalizeId(e.nombre || '').includes('cristina')
        ) || { id: 'Cristina', nombre: 'Cristina', hotel_id: 'Cumbria Spa&Hotel' };

        const testResult = window.resolveEmployeeDay({
            empleado: profile,
            empleadoId: profile.id || 'Cristina',
            hotel: profile.hotel_id || 'Cumbria Spa&Hotel',
            fecha: fechaTest,
            turnoBase: 'D',
            eventos,
            baseIndex: window._lastBaseIndex || null,
            allEvents: eventos,
            resolveId: resolveId
        });
        console.log(`[TEST CRISTINA VAC ${fechaTest}]`, testResult);
        console.log('[INTERPRETACION]',
            testResult.incidencia === 'VAC' || testResult.turno === 'VAC'
                ? '🚀 Motor resuelve VAC correctamente'
                : todosCristina.length === 0
                    ? '-R PROBLEMA DE DATOS: no hay eventos de Cristina en eventosActivos -  fallo en fetch/query'
                    : todosVAC.filter(e => JSON.stringify(e).toLowerCase().includes('cristina')).length === 0
                        ? '-R PROBLEMA DE MATCHING: hay eventos de Cristina pero ninguno de tipo VAC -  posible discrepancia campo tipo'
                        : '⚠️  PROBLEMA DE MOTOR/RENDER: el evento VAC existe y matchea pero resolveEmployeeDay no lo aplica'
        );
        return testResult;
    } else {
        console.warn('[debugVacCristina] resolveEmployeeDay no disponible');
        return null;
    }
};

function fmtDateLegacy(date) {
    if (!date) return '-';
    // Forzar mediodía para evitar desfases por zona horaria al parsear YYYY-MM-DD
    const d = new Date(String(date).includes('T') ? date : date + 'T12:00:00');
    if (isNaN(d.getTime())) return date;
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}
window.fmtDateLegacy = fmtDateLegacy;

// ==========================================
// 6. GESTION DE EMPLEADOS Y PERSONAL (RESTORED)
// ==========================================
// 6B. EMPLEADOS - LISTADO OPERATIVO EN LINEAS
// ==========================================
window._employeeLineFilters = window._employeeLineFilters || {
    hotel: 'all',
    estado: 'operativo',
    search: '',
    sort: 'operativo'
};

window.employeeNorm = (value) => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

window.employeeShortHotel = (hotel) => {
    const h = String(hotel || '').trim();
    if (!h) return 'Sin hotel';
    if (/cumbria/i.test(h)) return 'Cumbria';
    if (/guadiana|sercotel/i.test(h)) return 'Guadiana';
    return h;
};
window.isGhostEmployeeRecord = (profile = {}, stats = {}) => {
    const tipo = String(profile.tipo_personal || profile.tipo || profile.contrato || stats.tipo || '').toLowerCase();
    const nombre = String(profile.nombre || stats.emp || '').trim();
    const idInterno = String(profile.id_interno || '').trim();
    const id = String(profile.id || stats.id || '').trim();
    if (tipo.includes('placeholder') || tipo.includes('vacante')) return true;
    if (/^_dup_/i.test(nombre) || /^#?_dup_/i.test(id) || /^#?_dup_/i.test(idInterno)) return true;
    if (id === '-' || idInterno === '-') return true;
    return false;
};

window.isEmployeeTerminated = (profile = {}, evalDate = null) => {
    if (window.TurnosRules && typeof window.TurnosRules.isEmployeeTerminated === 'function') {
        return window.TurnosRules.isEmployeeTerminated(profile, evalDate);
    }
    if (!profile) return false;
    const isExcedencia = window.employeeNorm && (window.employeeNorm(profile.estado_empresa || '').includes('excedencia') || window.employeeNorm(profile.estado || '').includes('excedencia'));
    if (isExcedencia) return false;
    if (profile.fecha_baja && evalDate) return String(evalDate).trim().slice(0, 10) > String(profile.fecha_baja).trim().slice(0, 10);
    if (profile.activo === false) return true;
    if (window.employeeNorm && profile.estado_empresa && window.employeeNorm(profile.estado_empresa).includes('baja')) return true;
    if (profile.estado && String(profile.estado).toLowerCase().includes('inactivo')) return true;
    if (profile.estado && String(profile.estado).toLowerCase().includes('baja empresa')) return true;
    return false;
};

window.employeeDash = (value) => {
    if (value === 0) return '0';
    if (value === false || value === null || typeof value === 'undefined' || value === '') return '&mdash;';
    return escapeHtml(value);
};

window.employeeShiftBadge = (shift, extra = '') => {
    const raw = String(shift || '').trim();
    const code = window.normalizePreviewTurno ? window.normalizePreviewTurno(raw) : raw.toUpperCase();
    const cls = code === 'M' ? 'm' : code === 'T' ? 't' : code === 'N' ? 'n' : code === 'D' ? 'd' : raw.toUpperCase().startsWith('VAC') ? 'v' : raw.toUpperCase().startsWith('BAJA') ? 'b' : 'x';
    return `<span class="emp-line-shift emp-line-shift-${cls}">${raw ? escapeHtml(raw) : '&mdash;'}${extra ? ` <small>${escapeHtml(extra)}</small>` : ''}</span>`;
};

window.employeeExtractShift = (cell = {}) => {
    const rawCandidates = [
        cell.turno,
        cell.code,
        cell.turnoFinal,
        cell.turno_final,
        cell?._finalState?.turno,
        cell?.resultado?.turno
    ];
    const raw = rawCandidates.find(v => String(v || '').trim()) || '';
    let label = String(raw || '').trim();
    const tipo = String(cell?.tipo || cell?._finalState?.incidencia || '').trim().toUpperCase();
    if (tipo && !['NORMAL', 'CT'].includes(tipo)) {
        label = tipo === 'PERMISO' ? 'PERM' : tipo;
    }
    return label;
};

window.employeeStatusMeta = (estado) => {
    const key = window.employeeNorm(estado);
    if (key.includes('vac')) return { label: 'Vacaciones', cls: 'vacaciones', rank: 4 };
    if (key.includes('baja empresa') || key.includes('inactivo')) return { label: 'Baja empresa', cls: 'baja-definitiva', rank: 6 };
    if (key.includes('excedencia')) return { label: 'Excedencia', cls: 'excedencia', rank: 7 };
    if (key.includes('baja laboral') || key.includes('baja medica')) return { label: 'Baja laboral', cls: 'baja', rank: 5 };
    if (key.includes('baja') || key.includes('perm')) return { label: 'Baja', cls: 'baja', rank: 5 };
    return { label: 'Activo', cls: 'activo', rank: 1 };
};

window.getVacationOperationalStatus = function(ev, options = {}) {
    const { todayISO, totalDays = 0, computables = 0, noComputables = 0 } = options;
    const adminState = String(ev?.estado || '').toLowerCase();
    
    if (adminState.includes('anulad') || adminState.includes('cancel') || adminState === 'cancelled') {
        return { label: 'Anulada', cls: 'baja-definitiva' };
    }
    
    if (totalDays > 0 && noComputables >= totalDays) {
        return { label: 'No computable baja/IT', cls: 'baja' };
    }
    
    if (noComputables > 0) {
        return { label: 'Parcial baja/IT', cls: 'excedencia' };
    }
    
    const start = String(ev?.fecha_inicio || '').slice(0, 10);
    const end = String(ev?.fecha_fin || ev?.fecha_inicio || '').slice(0, 10);
    
    if (end && end < todayISO) {
        return { label: 'Consumida', cls: 'fijo' };
    }
    
    if (start && start > todayISO) {
        return { label: 'Pendiente', cls: 'activo' };
    }
    
    if (start && end && start <= todayISO && todayISO <= end) {
        return { label: 'En curso', cls: 'vacaciones' };
    }
    
    return { label: 'Pendiente', cls: 'activo' };
};

window.employeeOperationalRoleMeta = (rol) => {
    const key = window.employeeNorm(rol);
    if (key.includes('refuerzo')) return { label: 'Refuerzo', cls: 'ocasional', rank: 3 };
    if (key.includes('sust')) return { label: 'Sustituto', cls: 'sustituto', rank: 2 };
    return { label: 'Titular', cls: 'activo', rank: 1 };
};

window.employeeConfiguredRole = (profile) => {
    const key = window.employeeNorm(profile?.rol_operativo || profile?.rol || profile?.role || '');
    if (key.includes('refuerzo')) return 'refuerzo';
    if (key.includes('sust')) return 'sustituto';
    return 'titular';
};

window.buildEmployeeLineModel = (empleado) => {
    const profile = empleado?.profile || {};
    const stats = empleado?.stats || {};
    const assignedHotels = Array.isArray(profile.hoteles_asignados) ? profile.hoteles_asignados.filter(Boolean) : (typeof profile.hoteles_asignados === 'string' ? profile.hoteles_asignados.split(/[,;|]/).map(h => h.trim()).filter(Boolean) : []);
    const assignedHotelLabel = assignedHotels.length > 1 ? 'Ambos hoteles' : (assignedHotels[0] || stats.hotel || profile.hotel_id || profile.hotel || 'Sin hotel');
    const todayISO = empleado?.todayISO || window.isoDate(new Date());
    const events = Array.isArray(empleado?.eventos) ? empleado.eventos : [];
    const history = Array.isArray(stats.history) ? [...stats.history].sort((a, b) => a.fecha.localeCompare(b.fecha)) : [];
    const isWorkLikeShift = (h) => {
        const cls = String(h?.cls || '').toLowerCase();
        if (['m', 't', 'n', 'd', 'v', 'b', 'p'].includes(cls)) return true;
        const raw = String(h?.turno || '').trim().toUpperCase();
        if (!raw) return false;
        const norm = window.normalizeShiftValue ? window.normalizeShiftValue(raw) : raw;
        return ['M', 'T', 'N', 'D'].includes(norm) || raw.startsWith('VAC') || raw.startsWith('BAJA') || raw.startsWith('PERM');
    };
    const toHistoryItem = (h) => {
        if (!h) return null;
        const turno = window.employeeExtractShift(h.cell || {}) || String(h.turno || '').trim();
        const cls = h.cls && h.cls !== 'x'
            ? h.cls
            : (window.TurnosRules ? (window.TurnosRules.shiftKey(turno, h?.cell?.tipo) || 'x') : 'x');
        return { ...h, turno, cls };
    };
    const normalizedHistory = history.map(toHistoryItem).filter(Boolean);
    const todayHistory = normalizedHistory.filter(h => h.fecha === todayISO);
    let todayShift = todayHistory.find(isWorkLikeShift) || todayHistory[0] || null;
    let nextShift = normalizedHistory.find(h => h.fecha > todayISO && isWorkLikeShift(h)) || null;
    const id = profile.id || stats.id || stats.emp || '';
    
    let todayLabel = todayShift?.turno || '—';
    let nextLabel = nextShift?.turno || '—';

    const baseIndex = window._lastBaseIndex || window._baseIndex || null;
    const allEventsForResolving = window.eventosActivos || window.eventosGlobales || events || [];
    const resolveId = window.normalizeId || ((raw) => String(raw || '').trim());

    if (window.resolveEmployeeDay) {
        const resHoy = window.resolveEmployeeDay({
            empleado: profile,
            empleadoId: id,
            hotel: assignedHotelLabel,
            fecha: todayISO,
            eventos: allEventsForResolving,
            baseIndex,
            allEvents: allEventsForResolving,
            resolveId
        });
        if (resHoy && resHoy.turno && resHoy.turno !== '—') {
            const cls = window.TurnosRules ? (window.TurnosRules.shiftKey(resHoy.turno, resHoy.incidencia) || 'x') : 'x';
            todayShift = {
                turno: resHoy.turno,
                cls: cls,
                cambio: resHoy.cambio || resHoy.intercambio
            };
            todayLabel = resHoy.turno;
        } else {
            todayShift = null;
            todayLabel = '—';
        }

        nextShift = null;
        nextLabel = '—';
        let curr = new Date(todayISO + 'T12:00:00');
        for (let d = 1; d <= 30; d++) {
            curr.setDate(curr.getDate() + 1);
            const iso = window.isoDate(curr);
            const res = window.resolveEmployeeDay({
                empleado: profile,
                empleadoId: id,
                hotel: assignedHotelLabel,
                fecha: iso,
                eventos: allEventsForResolving,
                baseIndex,
                allEvents: allEventsForResolving,
                resolveId
            });
            if (res && res.turno && res.turno !== '—') {
                const cls = window.TurnosRules ? (window.TurnosRules.shiftKey(res.turno, res.incidencia) || 'x') : 'x';
                nextShift = {
                    turno: res.turno,
                    cls: cls,
                    fecha: iso
                };
                nextLabel = res.turno;
                break;
            }
        }
    }
    const nombre = profile.nombre || stats.emp || id || 'Empleado';
    const tipoEstructural = window.getEmployeeStructuralType ? window.getEmployeeStructuralType(profile) : (profile.tipo_personal || profile.contrato || profile.tipo || 'fijo');
    const activeEvents = events.filter(ev => {
        const start = String(ev.fecha_inicio || '').slice(0, 10);
        const end = String(ev.fecha_fin || start || '').slice(0, 10);
        return (ev.estado || 'activo') !== 'anulado' && start && start <= todayISO && todayISO <= end;
    });
    const activeAbsences = activeEvents.filter(ev => {
        const isAbs = /VAC|BAJA|PERM/i.test(String(ev.tipo || ''));
        if (!isAbs) return false;

        if (typeof window.isTitularOfAbsence === 'function') {
            return window.isTitularOfAbsence(ev, id);
        }

        return true;
    });
    const activeChanges = activeEvents.filter(ev => /CAMBIO|INTERCAMBIO|REFUERZO/i.test(String(ev.tipo || '')));
    const hasExplicitRefuerzo = activeEvents.some(ev => Boolean(ev.isRefuerzo === true || ev.origen === 'refuerzo' || ev.payload?.tipo_modulo === 'refuerzo' || ev.meta?.refuerzo === true || /REFUERZO/i.test(String(ev.tipo || ''))));
    const isSubstitute = Boolean(
        todayShift?.cell?.real &&
        todayShift?.cell?.titular &&
        todayShift.cell.real !== todayShift.cell.titular
    ) || activeEvents.some(ev => {
        const tipo = String(ev.tipo || '');

        if (/VAC|BAJA|PERM/i.test(tipo)) {
            return typeof window.isTitularOfAbsence === 'function'
                ? !window.isTitularOfAbsence(ev, id)
                : false;
        }

        if (/SUSTITUCION|COBERTURA/i.test(tipo)) {
            if (typeof window.isTitularOfAbsence === 'function') {
                return !window.isTitularOfAbsence(ev, id);
            }
            return true;
        }

        return false;
    });
    const configuredRole = window.employeeConfiguredRole ? window.employeeConfiguredRole(profile) : 'titular';
    const rolOperativo = hasExplicitRefuerzo ? 'refuerzo' : (isSubstitute ? 'sustituto' : configuredRole);

    const isExcedencia = window.employeeNorm(profile.estado_empresa || '').includes('excedencia') || window.employeeNorm(profile.estado || '').includes('excedencia');
    const isTerminated = window.isEmployeeTerminated(profile, todayISO);
    let estado = isExcedencia ? 'Excedencia' : (isTerminated ? 'Baja empresa' : 'Activo');
    if (!isTerminated && !isExcedencia) {
        if (todayShift?.cls === 'v' || activeAbsences.some(ev => /VAC/i.test(ev.tipo || ''))) estado = 'Vacaciones';
        else if (todayShift?.cls === 'b' || activeAbsences.some(ev => /BAJA|PERM/i.test(ev.tipo || ''))) estado = 'Baja laboral';
    }

    if (isExcedencia) {
        todayShift = null;
        nextShift = null;
        todayLabel = '—';
        nextLabel = '—';
    }

    const bajas = (stats.b || 0) + (stats.p || 0);
    const ajusteVac = Number(profile.ajuste_vacaciones_dias || 0);

    return {
        id,
        nombre,
        hotel: assignedHotelLabel,
        puesto: profile.puesto || profile.categoria || 'Personal',
        tipo: tipoEstructural,
        tipoEmpleado: tipoEstructural,
        rolOperativo,
        estado,
        id_interno: profile.id_interno,
        turnoHoy: todayShift ? { turno: todayShift.turno, cls: todayShift.cls, cambio: Boolean(todayShift?.cell?.cambio) } : null,
        proximoTurno: nextShift ? { turno: nextShift.turno, cls: nextShift.cls, fecha: nextShift.fecha } : null,
        todayShift,
        todayLabel,
        nextShift,
        nextLabel,
        resumen30d: {
            mananas: stats.m || null,
            tardes: stats.t || null,
            noches: stats.n || null,
            descansos: stats.d || null,
            vacaciones: stats.v || null,
            bajas: bajas || null
        },
        vacacionesUsadas: stats.v || null,
        bajas: bajas || null,
        cambiosActivos: activeChanges.length || (todayShift?.cell?.cambio ? 1 : null),
        saldoVacaciones: Number.isFinite(ajusteVac) && ajusteVac !== 0 ? ajusteVac : null,
        saldoDescansos: null,
        profile,
        history: normalizedHistory,
        events,
        activeEvents,
        hasExplicitRefuerzo,
        isSubstitute
    };
};

window.renderEmployeeLine = (line) => {
    const status = window.employeeStatusMeta(line.estado);
    const typeMeta = window.employeeProfileTypeMeta ? window.employeeProfileTypeMeta(line.tipoEmpleado || line.tipo) : { label: line.tipoEmpleado || line.tipo || 'Fijo', cls: 'fijo' };
    const roleMeta = window.employeeOperationalRoleMeta ? window.employeeOperationalRoleMeta(line.rolOperativo) : { label: line.rolOperativo || 'Titular', cls: 'activo' };
    const nextShiftDateVal = line.nextShift?.fecha || line.proximoTurno?.fecha || '';
    const nextDate = nextShiftDateVal ? new Date(`${nextShiftDateVal}T12:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' }) : '';
    const id = escapeHtml(line.id || 'N/A');
    
    const todayText = line.todayLabel || line.todayShift?.turno || line.turnoHoy?.turno || '—';
    const nextText = line.nextLabel || line.nextShift?.turno || line.proximoTurno?.turno || '—';
    return `
        <div class="emp-line-row advanced" style="display:grid; grid-template-columns: 110px 2fr 1.1fr 1.4fr 0.9fr 0.9fr 0.9fr 0.9fr 0.9fr 140px; gap:10px; align-items:center; padding:14px 12px; border-bottom:1px solid var(--border); background:var(--surface);" onclick="window.openEmpDrawer('${id}')">
            <span class="el-id" style="display:flex; flex-direction:column; gap:2px;">
                <strong style="color: var(--accent); font-size:0.85rem;">${escapeHtml(line.id_interno || '-')}</strong>
                <small style="opacity:0.5; font-size:0.6rem;">#${id}</small>
            </span>
            <span class="el-name-block" style="display:flex; flex-direction:column; gap:2px; min-width:0;"><strong style="line-height:1.15;">${escapeHtml(line.nombre)}</strong><small style="opacity:.75; line-height:1.15;">${escapeHtml(line.puesto)}</small></span>
            <span class="el-hotel">${escapeHtml(window.employeeShortHotel(line.hotel))}</span>
            <span class="el-text">${escapeHtml(line.puesto)}</span>
            <span class="el-pill type el-type-${escapeHtml(typeMeta.cls || 'fijo')}" title="Tipo de empleado">${escapeHtml(typeMeta.label)}</span>
            <span class="el-pill role el-role-${escapeHtml(roleMeta.cls || 'activo')}" title="Rol operativo">${escapeHtml(roleMeta.label)}</span>
            <span class="emp-line-status emp-line-status-${status.cls}">${escapeHtml(status.label)}</span>
            <span>${window.employeeShiftBadge(todayText)}</span>
            <span>${window.employeeShiftBadge(nextText, nextDate)}</span>
            <span class="emp-line-actions" style="display:flex; gap:6px; justify-content:flex-end;" onclick="event.stopPropagation()">
                <button type="button" style="border:1px solid var(--border); background:var(--bg2); color:var(--text); border-radius:8px; padding:6px 10px; font-weight:700; cursor:pointer;" onclick="window.openEmpDrawer('${id}')">Ficha</button>
                <button type="button" style="border:1px solid var(--border); background:var(--bg2); color:var(--text); border-radius:8px; padding:6px 10px; font-weight:700; cursor:pointer;" onclick="window.switchSection('preview')">Turnos</button>
            </span>
        </div>
    `;
};
window.renderEmployeeLineRows = () => {
    const area = $('#employeesContent');
    if (!area || !window._employeeLineModels) return;
    const filters = window._employeeLineFilters;
    const restoreSearchFocus = document.activeElement?.id === 'empLineSearch';
    const q = window.employeeNorm(filters.search);
    let lines = [...window._employeeLineModels].filter(line => {
        if (filters.hotel !== 'all') {
            const hNorm = window.employeeShortHotel(line.hotel);

            if (
                filters.hotel === 'cumbria' &&
                hNorm !== 'Cumbria' &&
                hNorm !== 'Ambos hoteles'
            ) {
                return false;
            }

            if (
                filters.hotel === 'guadiana' &&
                hNorm !== 'Guadiana' &&
                hNorm !== 'Ambos hoteles'
            ) {
                return false;
            }
        }
        if (filters.estado !== 'all') {
            if (filters.estado === 'operativo' && (line.estado === 'Baja laboral' || line.estado === 'Baja empresa' || line.estado === 'Baja' || line.estado === 'Excedencia')) return false;
            if (filters.estado === 'apoyo' && line.tipoEmpleado !== 'apoyo') return false;
            if (filters.estado === 'ocasional' && line.tipoEmpleado !== 'ocasional') return false;
            if (filters.estado === 'sustituto' && line.rolOperativo !== 'sustituto') return false;
            if (filters.estado === 'refuerzo' && line.rolOperativo !== 'refuerzo') return false;
            if (!['operativo', 'apoyo', 'ocasional', 'sustituto', 'refuerzo'].includes(filters.estado) && line.estado !== filters.estado) return false;
        }
        return !q || window.employeeNorm(`${line.nombre} ${line.id} ${line.id_interno || ''}`).includes(q);
    });
    const sorters = {
        operativo: (a, b) => window.employeeStatusMeta(a.estado).rank - window.employeeStatusMeta(b.estado).rank || a.nombre.localeCompare(b.nombre),
        nombre: (a, b) => a.nombre.localeCompare(b.nombre),
        hotel: (a, b) => a.hotel.localeCompare(b.hotel) || a.nombre.localeCompare(b.nombre),
        noches: (a, b) => (b.resumen30d.noches || 0) - (a.resumen30d.noches || 0),
        vacaciones: (a, b) => (b.vacacionesUsadas || 0) - (a.vacacionesUsadas || 0),
        saldoVacaciones: (a, b) => (b.saldoVacaciones || 0) - (a.saldoVacaciones || 0),
        cambiosActivos: (a, b) => (b.cambiosActivos || 0) - (a.cambiosActivos || 0)
    };
    lines.sort(sorters[filters.sort] || sorters.operativo);
    const hotels = window._employeeLineHotels || [];
    const stateOptions = ['operativo', 'Activo', 'Vacaciones', 'Baja laboral', 'Baja empresa', 'Excedencia', 'apoyo', 'ocasional', 'sustituto', 'refuerzo', 'all'];
    area.innerHTML = `
        <div class="employees-dashboard line-mode" style="display:grid; gap:12px; margin-bottom:14px; border:1px solid rgba(29,78,216,.18); border-radius:18px; padding:16px; background:linear-gradient(120deg, rgba(15,23,42,.94), rgba(29,78,216,.92)); box-shadow:0 10px 24px rgba(15,23,42,.18);">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
                <div style="display:flex; align-items:center; gap:10px;">
                    <div style="width:34px; height:34px; border-radius:10px; display:flex; align-items:center; justify-content:center; background:linear-gradient(135deg,#f59e0b,#f97316); color:#0b1220; font-weight:900;">E</div>
                    <div>
                        <div style="font-size:1.05rem; font-weight:900; color:#f8fafc; line-height:1;">Centro de Operaciones de Personal</div>
                        <div style="font-size:0.75rem; color:#cbd5e1; font-weight:700; margin-top:3px;">Seguimiento activo de plantilla, incidencias y coberturas</div>
                    </div>
                </div>
            </div>
            <div class="ed-summary" style="display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:10px;">
                <div style="padding:10px 12px; border:1px solid var(--border); border-radius:12px; background:var(--surface);"><span style="display:block; font-size:0.68rem; font-weight:800; text-transform:uppercase; color:var(--text-dim);">Filas visibles</span><strong style="font-size:1.1rem;">${lines.length}</strong></div>
                <div style="padding:10px 12px; border:1px solid var(--border); border-radius:12px; background:var(--surface);"><span style="display:block; font-size:0.68rem; font-weight:800; text-transform:uppercase; color:var(--text-dim);">Activos</span><strong style="font-size:1.1rem;">${lines.filter(l => l.estado === 'Activo').length}</strong></div>
                <div style="padding:10px 12px; border:1px solid var(--border); border-radius:12px; background:var(--surface);"><span style="display:block; font-size:0.68rem; font-weight:800; text-transform:uppercase; color:var(--text-dim);">Incidencias</span><strong style="font-size:1.1rem;">${lines.filter(l => l.estado !== 'Activo').length}</strong></div>
                <div style="padding:10px 12px; border:1px solid var(--border); border-radius:12px; background:var(--surface);"><span style="display:block; font-size:0.68rem; font-weight:800; text-transform:uppercase; color:var(--text-dim);">Apoyo/Ocasional</span><strong style="font-size:1.1rem;">${lines.filter(l => ['apoyo', 'ocasional'].includes(l.tipoEmpleado)).length}</strong></div>
                <div style="padding:10px 12px; border:1px solid var(--border); border-radius:12px; background:var(--surface);"><span style="display:block; font-size:0.68rem; font-weight:800; text-transform:uppercase; color:var(--text-dim);">Refuerzos hoy</span><strong style="font-size:1.1rem;">${lines.filter(l => l.rolOperativo === 'refuerzo').length}</strong></div>
            </div>
            <div class="ed-tools" style="display:grid; grid-template-columns:1.2fr 1fr 1fr 1fr; gap:8px;">
                <input id="empLineSearch" type="search" value="${escapeHtml(filters.search)}" placeholder="Buscar nombre o ID">
                <select id="empLineHotel">
                    <option value="all" ${filters.hotel === 'all' ? 'selected' : ''}>Todos los hoteles</option>
                    <option value="cumbria" ${filters.hotel === 'cumbria' ? 'selected' : ''}>Cumbria</option>
                    <option value="guadiana" ${filters.hotel === 'guadiana' ? 'selected' : ''}>Guadiana</option>
                </select>
                <select id="empLineEstado">${stateOptions.map(s => `<option value="${escapeHtml(s)}" ${filters.estado === s ? 'selected' : ''}>${escapeHtml(s === 'all' ? 'Todos los estados' : s === 'operativo' ? 'Operativo sin bajas' : s === 'apoyo' ? 'Tipo: Apoyo' : s === 'ocasional' ? 'Tipo: Ocasional' : s === 'sustituto' ? 'Rol: Sustituto' : s === 'refuerzo' ? 'Rol: Refuerzo' : s)}</option>`).join('')}</select>
                <select id="empLineSort">
                    <option value="operativo" ${filters.sort === 'operativo' ? 'selected' : ''}>Orden operativo</option>
                    <option value="nombre" ${filters.sort === 'nombre' ? 'selected' : ''}>Nombre</option>
                    <option value="hotel" ${filters.sort === 'hotel' ? 'selected' : ''}>Hotel</option>
                    <option value="noches" ${filters.sort === 'noches' ? 'selected' : ''}>Noches</option>
                    <option value="vacaciones" ${filters.sort === 'vacaciones' ? 'selected' : ''}>Vacaciones</option>
                    <option value="saldoVacaciones" ${filters.sort === 'saldoVacaciones' ? 'selected' : ''}>Saldo vacaciones</option>
                    <option value="cambiosActivos" ${filters.sort === 'cambiosActivos' ? 'selected' : ''}>Cambios activos</option>
                </select>
            </div>
            <div class="ed-actions" style="display:flex; align-items:center; gap:12px;">
                <button type="button" class="emp-new-btn" style="border:0; background:linear-gradient(135deg,#1d4ed8,#4f46e5); color:#fff; border-radius:10px; padding:10px 14px; font-weight:800; cursor:pointer;" onclick="window.openNewEmployeeDrawer()"><i class="fas fa-user-plus"></i><span>Nuevo empleado</span></button>
                <span style="font-weight:700; color:var(--text-dim);">Ficha inteligente con ID interno protegido.</span>
            </div>
        </div>
        <div class="employees-line-table advanced" style="border:1px solid var(--border); border-radius:14px; overflow:hidden; background:var(--surface);">
            <div class="emp-line-header advanced" style="display:grid; grid-template-columns: 110px 2fr 1.1fr 1.4fr 0.9fr 0.9fr 0.9fr 0.9fr 0.9fr 140px; gap:10px; align-items:center; padding:12px; font-size:0.76rem; font-weight:800; text-transform:uppercase; color:var(--text-dim); background:var(--bg2); border-bottom:1px solid var(--border);">
                <span>ID</span><span>Nombre</span><span>Hotel</span><span>Puesto</span><span>Tipo</span><span>Rol</span><span>Estado</span><span>Hoy</span><span>Proximo</span><span>Acciones</span>
            </div>
            ${lines.length ? lines.map(window.renderEmployeeLine).join('') : '<div class="employees-empty-line">No hay empleados para los filtros actuales.</div>'}
        </div>
    `;
    $('#empLineSearch')?.addEventListener('input', (e) => {
        window._employeeLineFilters.search = e.target.value;
        clearTimeout(window._employeeLineSearchTimer);
        window._employeeLineSearchTimer = setTimeout(() => window.renderEmployeeLineRows(), 260);
    });
    $('#empLineHotel')?.addEventListener('change', (e) => { window._employeeLineFilters.hotel = e.target.value; window.renderEmployeeLineRows(); });
    $('#empLineEstado')?.addEventListener('change', (e) => { window._employeeLineFilters.estado = e.target.value; window.renderEmployeeLineRows(); });
    $('#empLineSort')?.addEventListener('change', (e) => { window._employeeLineFilters.sort = e.target.value; window.renderEmployeeLineRows(); });
    if (restoreSearchFocus) {
        const search = document.getElementById('empLineSearch');
        search?.focus();
        const pos = String(window._employeeLineFilters.search || '').length;
        search?.setSelectionRange?.(pos, pos);
    }
};


window.populateEmployees = async () => {
    const area = $('#employeesContent'); if (!area) return;
    area.innerHTML = '<div style="padding:4rem; text-align:center;"><i class="fas fa-spinner fa-spin"></i> Cargando empleados...</div>';
    
    try {
        // Rango de 30 días pasados y 7 días futuros para estadísticas y estado
        const today = new Date();
        const end = new Date();
        end.setDate(today.getDate() + 7);
        const start = new Date();
        start.setDate(today.getDate() - 30);
        const startISO = window.isoDate(start) || start.toISOString().split('T')[0];
        const endISO = window.isoDate(end) || end.toISOString().split('T')[0];
        const todayISO = window.isoDate(today) || today.toISOString().split('T')[0];

        const { rows, eventos } = await window.TurnosDB.fetchRangoCalculado(startISO, endISO);
        // Usar eventosGlobales si Vista Previa ya los cargó con rango ampliado;
        // si no, usar los propios (rango hoy-30 a hoy+7)
        if (!window.eventosGlobales || window.eventosGlobales.length === 0) {
            window.eventosGlobales = eventos;
            window.eventosActivos = eventos;
        } else {
            window.eventosActivos = window.eventosGlobales;
        }
        
        const profilesResult = await window.TurnosDB.getEmpleados();
        window.empleadosGlobales = profilesResult;
        
        const profiles = {};
        const profileByNorm = new Map();
        profilesResult.forEach(p => {
            profiles[p.id || p.nombre] = p;
            if (p.id) profileByNorm.set(window.employeeNorm(p.id), p);
            if (p.nombre) profileByNorm.set(window.employeeNorm(p.nombre), p);
        });
        
        const excelSource = await window.loadAdminExcelSourceRows();
        
        // Save to window._lastRawTurnosBase
        window._lastRawTurnosBase = rows;

        // Build global baseIndex for resolving shifts in populateEmployees
        const baseRowsForIndex = [];
        if (Array.isArray(rows)) {
            rows.forEach(r => {
                baseRowsForIndex.push({
                    empleadoId: r.empleado_id || r.empleadoId,
                    fecha: r.fecha,
                    turno: r.turno
                });
            });
        }
        if (excelSource) {
            Object.values(excelSource).flat().forEach(sRow => {
                const fechasSemana = window.getFechasSemana ? window.getFechasSemana(sRow.weekStart || sRow.week_start) : [];
                (sRow.values || sRow.turnos || []).forEach((turno, idx) => {
                    const fecha = fechasSemana[idx];
                    if (fecha && turno !== null && turno !== undefined && String(turno).trim() !== '') {
                        baseRowsForIndex.push({
                            empleadoId: sRow.empleadoId || sRow.displayName,
                            fecha,
                            turno
                        });
                    }
                });
            });
        }
        if (Array.isArray(window._employeeProfileBaseRows)) {
            window._employeeProfileBaseRows.forEach(r => {
                baseRowsForIndex.push({
                    empleadoId: r.empleado_id || r.empleadoId,
                    fecha: r.fecha,
                    turno: r.turno
                });
            });
        }

        const { baseIndex } = (window.buildIndices && baseRowsForIndex.length > 0)
            ? window.buildIndices(profilesResult || [], [], baseRowsForIndex)
            : { baseIndex: null };

        window._lastBaseIndex = baseIndex;

        // Generar lista de fechas
        const dates = [];
        let curr = new Date(start);
        while (curr <= end) {
            dates.push(window.isoDate(curr) || curr.toISOString().split('T')[0]);
            curr.setDate(curr.getDate() + 1);
        }

        const stats = {};
        const getStat = (empName, hotelName) => {
            if (!stats[empName]) {
                stats[empName] = { 
                    emp: empName,
                    hotel: hotelName || 'Sin Hotel',
                    m: 0, t: 0, n: 0, v: 0, d: 0, b: 0, x: 0,
                    history: [],
                    eventos: []
                };
            }
            return stats[empName];
        };

        const hotelsList = await window.TurnosDB.getHotels();
        
        // Iterar el motor por cada hotel y cada día para extraer el Roster final operativo
        hotelsList.forEach(hName => {
            dates.forEach(date => {
                const hotelExcelRows = excelSource[hName] || [];
                const ambosExcelRows = excelSource['Ambos hoteles'] || [];
                const combinedExcelRows = [...hotelExcelRows, ...ambosExcelRows];
                const weekSeed = combinedExcelRows.find(r => window.getFechasSemana(r?.weekStart).includes(date));
                if (!weekSeed) return;

                // Lunes correspondiente a este día
                const weekStartIso = weekSeed.weekStart;
                const fechasSemana = window.getFechasSemana(weekStartIso);
                const sourceIndex = Math.max(0, fechasSemana.indexOf(date));

                const weekExcelRows = combinedExcelRows.filter(r => r.weekStart === weekStartIso);
                if (weekExcelRows.length === 0) return; // Si no hay excel para esa semana, saltamos
                
                const dayRoster = window.TurnosEngine.buildDayRoster({ date, hotel: hName, employees: profilesResult, events: eventos, sourceRows: weekExcelRows, sourceIndex, baseIndex });
                dayRoster.forEach(entry => {
                    const s = getStat(entry.displayAs || entry.id || entry.norm, hName);
                    if (!s) return;
                    const cell = entry.cell || {};
                    let label = cell.turno || '';
                    if (cell.tipo && cell.tipo !== 'NORMAL' && cell.tipo !== 'CT') label = cell.tipo;
                    const cls = window.TurnosRules ? window.TurnosRules.shiftKey(label, cell.tipo) : '';
                    if (date <= todayISO) {
                        if (cls === 'm') s.m++;
                        else if (cls === 't') s.t++;
                        else if (cls === 'n') s.n++;
                        else if (cls === 'v') s.v++;
                        else if (cls === 'd') s.d++;
                        else if (cls === 'b') s.b++;
                        else if (String(cell.tipo || '').toUpperCase().startsWith('PERM')) s.p++;
                    }
                    s.history.push({ fecha: date, turno: label || '', cls: cls || 'x', cell });
                });
            });
        });
        profilesResult.forEach(profile => {
            const s = getStat(profile.id || profile.nombre, profile.hotel_id || profile.hotel || 'Sin hotel');
            if (s) { s.id = profile.id || s.id; s.emp = profile.nombre || s.emp; }
        });
        eventos.forEach(ev => {
            [ev.empleado_id, ev.empleado_destino_id, ev.sustituto, ev.sustituto_id, ev.payload?.empleado_destino_id, ev.payload?.sustituto].forEach(empId => {
                const profile = profileByNorm.get(window.employeeNorm(empId));
                const s = getStat(profile?.id || profile?.nombre || empId, ev.hotel_origen || ev.hotel_destino || profile?.hotel_id || 'Sin hotel');
                if (s) s.eventos.push(ev);
            });
        });
        const models = Object.values(stats)
            .filter(s => {
                const n = s.emp || s.id || '';
                const lower = n.toLowerCase();
                return n.trim() !== '' && !n.includes('---') && !n.includes('___') && lower !== 'vacante' && lower !== '¿?';
            })
            .map(s => {
                const profile = profileByNorm.get(window.employeeNorm(s.id)) || profileByNorm.get(window.employeeNorm(s.emp)) || {};
                return window.buildEmployeeLineModel({ stats: s, profile, todayISO, eventos: s.eventos });
            });
        window._employeeLineModels = models;
        window._employeeLineHotels = [...new Set(models.map(m => m.hotel).filter(Boolean))].sort();
        window._lastStats = Object.fromEntries(models.map(model => [String(model.id), model]));
        window.renderEmployeeLineRows();
    } catch (e) {
        area.innerHTML = `<div style="color:red; padding:2rem;">Error cargando empleados: ${escapeHtml(e.message)}</div>`;
        console.error(e);
    }
};

window.renderEmployeeHistoryItem = (h) => `
    <div class="history-item compact">
        <div class="hi-date"><span class="hi-day">${new Date(`${h.fecha}T12:00:00`).toLocaleDateString('es-ES', {day:'2-digit'})}</span><span class="hi-month">${new Date(`${h.fecha}T12:00:00`).toLocaleDateString('es-ES', {month:'short'}).replace('.','').toUpperCase()}</span></div>
        <div class="hi-info"><div class="sc-label">${window.employeeShiftBadge(h.turno || '')}</div></div>
        <div class="hi-type">${h.cell?.cambio ? '<span class="emp-change-icon">-x</span>' : ''}</div>
    </div>
`;

// ==========================================
// 11. MOTOR DE CONFLICTOS OPERATIVOS
// ==========================================

/**
 * Motor de Conflictos V3: Análisis contextual y agrupado.
 * Evita ruido y prioriza la operativa real.
 */
window.detectarConflictosOperativos = async (fecha, hotel, inputEventos = null, inputResolveId = null, inputTurnos = null, inputEmpleados = null) => {
    const groupedConflicts = {
        CRITICAL: [],
        WARNING: [],
        INFO: []
    };
    
    // V12.5.2: Garantizar contexto si no se pasa explícitamente (ej. desde publicación)
    let eventos = inputEventos;
    let resolveId = inputResolveId;
    let turnos = inputTurnos;
    let empleados = inputEmpleados;

    if (!empleados && window.TurnosDB?.getEmpleados) {
        empleados = await window.TurnosDB.getEmpleados();
    }
    if (!turnos && window.TurnosDB?.fetchRango) {
        turnos = await window.TurnosDB.fetchRango(fecha, fecha);
    }
    let emps = (window._employeeLineModels && window._employeeLineModels.length > 0)
        ? window._employeeLineModels.filter(e => e.activo !== false && (hotel === 'TODOS' || e.hotel === hotel))
        : (empleados || []).filter(e => e.activo !== false && (hotel === 'TODOS' || e.hotel_id === hotel || e.hotel === hotel));
    
    if (!eventos && window.TurnosDB?.fetchEventos) {
        const today = window.isoDate(new Date());
        eventos = await window.TurnosDB.fetchEventos(window.addIsoDays(today, -30), window.addIsoDays(today, 60));
    }

    if (!resolveId && empleados) {
        const idMap = new Map();
        const nameToIds = new Map();
        empleados.forEach(p => {
            const normId = window.normalizeId(p.id);
            const normName = window.normalizeId(p.nombre);
            idMap.set(normId, p.id);
            if (!nameToIds.has(normName)) nameToIds.set(normName, new Set());
            nameToIds.get(normName).add(p.id);
        });
        resolveId = (raw) => {
            const norm = window.normalizeId(raw);
            if (idMap.has(norm)) return idMap.get(norm);
            const ids = nameToIds.get(norm);
            return (ids && ids.size === 1) ? Array.from(ids)[0] : norm;
        };
    }
    
    const todayISO = window.isoDate(new Date());

    // 1. Análisis de Integridad (Agrupado)
    // Filtramos empleados reales (excluyendo plazas pendientes como '¿?') que no tengan ID Interno
    const empsSinId = emps.filter(e => (!e.id_interno || String(e.id_interno).trim() === '') && e.id !== '¿?');
    if (empsSinId.length > 0) {
        groupedConflicts.CRITICAL.push({
            type: 'SIN_ID',
            count: empsSinId.length,
            title: 'Mapeo de Identidad Pendiente',
            desc: `Existen ${empsSinId.length} perfiles operativos sin identificador único persistente (id_interno).`,
            suggestion: 'Asigna un código EMP-XXXX desde la ficha de cada empleado para asegurar la integridad histórica.',
            action: { label: 'Ir a Personal', fn: 'window.switchSection("employees")' }
        });
    }

    // 2. Análisis por Empleado (Contextual)
    for (const emp of emps) {
        const empId = emp.id || emp.nombre;
        // Ignorar sustitutos o refuerzos si el nombre contiene marcas temporales (ej. "REF-")
        if (String(empId).includes('REF-') || String(emp.tipo || '').toLowerCase().includes('refuerzo')) continue;

        const info = window.resolveEmployeeDay ? window.resolveEmployeeDay({
            empleado: emp,
            empleadoId: empId,
            fecha,
            eventos: emp.events,
            allEvents: eventos,
            resolveId: resolveId
        }) : null;
        
        // A. Ausencia de Turno Crítica
        // Solo para fijos con jornada completa y >2 días de vacío total
        if (!info || (!info.turno && !info.incidencia)) {
            const isFijoCompleto = String(emp.tipo || '').toLowerCase().includes('fijo') && !String(emp.tipo || '').toLowerCase().includes('parcial');
            
            if (isFijoCompleto) {
                const history = emp.history || [];
                const lastDays = [...history].sort((a,b) => b.fecha.localeCompare(a.fecha))
                    .filter(h => h.fecha < fecha).slice(0, 2);
                
                const gapCount = lastDays.filter(h => !h.turno && !h.incidencia).length;
                if (gapCount >= 2) {
                    groupedConflicts.CRITICAL.push({
                        type: 'SIN_TURNO',
                        empId, fecha,
                        title: 'Falta de Programación Crítica',
                        desc: `${emp.nombre} lleva >2 días sin asignación ni descanso registrado.`,
                        suggestion: 'Asignar turno o marcar Descanso (D) para evitar incidencias legales.'
                    });
                }
            }
        }

        // B. Regla de Jornada Progresiva (5d/6d/7+)
        // Solo cuenta como trabajo: cls 'm' (Mañana), 't' (Tarde), 'n' (Noche).
        // '-', D, VAC, BAJA, PERM no son trabajo.
        const WORK_CLS = new Set(['m', 't', 'n']);
        const esTurnoLaboral = (h) => WORK_CLS.has(h?.cls);

        let workedDays = 0;
        if (info && esTurnoLaboral({ cls: window.TurnosRules?.shiftKey(info.turno || '', 'NORMAL') })) {
            const history = emp.history || [];
            const sortedHistory = [...history].sort((a, b) => b.fecha.localeCompare(a.fecha));
            const before = sortedHistory.filter(h => h.fecha < fecha).slice(0, 8);
            
            workedDays = 1;
            const diasContados = [fecha];
            for (const h of before) {
                if (esTurnoLaboral(h)) {
                    workedDays++;
                    diasContados.push(h.fecha);
                } else {
                    break; // cadena rota: parar
                }
            }

            if (workedDays >= 7) {
                groupedConflicts.CRITICAL.push({ type: 'JORNADA', severity: 'CRITICAL', empId, title: 'Riesgo Laboral Extremo', desc: `${emp.nombre} lleva ${workedDays} días laborales seguidos (${diasContados.slice(0,3).join(', ')}...).`, suggestion: 'Bloquear jornada y asignar descanso hoy.' });
            } else if (workedDays === 6) {
                groupedConflicts.WARNING.push({ type: 'JORNADA', severity: 'WARNING', empId, title: 'Exceso de Jornada', desc: `${emp.nombre} lleva 6 días laborales: ${diasContados.join(', ')}.`, suggestion: 'Programar descanso mañana.' });
            } else if (workedDays === 5) {
                groupedConflicts.INFO.push({ type: 'JORNADA', severity: 'INFO', empId, title: 'Próximo a límite (5d)', desc: `${emp.nombre} cumplirá 5 días laborales hoy.`, suggestion: 'Sugerido descanso en 48h.' });
            }
        }
    }

    // 3. Cobertura Crítica (Turnos Clave)
    const targetHotels = (hotel === 'TODOS' || !hotel)
        ? ['Cumbria Spa&Hotel', 'Sercotel Guadiana']
        : [hotel];

    const absenceTypes = ['VAC', 'BAJA', 'IT', 'PERMISO', 'PERM', 'FORMACION', 'AUSENCIA'];
    const activeAbsenceByEmp = new Map();
    (eventos || []).forEach(ev => {
        const evTipo = String(ev.tipo || '').toUpperCase().trim();
        const evEstado = String(ev.estado || 'activo').toLowerCase().trim();
        if (evEstado === 'anulado' || evEstado === 'rechazado') return;
        const fin = ev.fecha_fin || ev.fecha_inicio;
        if (ev.fecha_inicio <= fecha && fin >= fecha && absenceTypes.includes(evTipo)) {
            const titularKey = String(ev.empleado_id || '').toLowerCase().trim();
            activeAbsenceByEmp.set(titularKey, ev);
        }
    });

    targetHotels.forEach(h => {
        let hasNoche = false;

        // A. Turnos registrados para la fecha en este hotel
        (turnos || []).forEach(t => {
            const tHotel = t.hotel_id || t.hotel;
            if (tHotel !== h) return;
            const shiftCode = String(t.turno || '').toUpperCase().trim();
            if (shiftCode === 'N' || shiftCode.includes('NOCHE')) {
                const empKey = String(t.empleado_id || '').toLowerCase().trim();
                const absence = activeAbsenceByEmp.get(empKey);
                if (!absence || absence.empleado_destino_id || absence.sustituto) {
                    hasNoche = true;
                }
            }
        });

        // B. Eventos de sustitución/cobertura con turno Noche
        if (!hasNoche) {
            (eventos || []).forEach(ev => {
                const evHotel = ev.hotel_destino || ev.hotel_origen;
                if (evHotel !== h) return;
                const fin = ev.fecha_fin || ev.fecha_inicio;
                if (ev.fecha_inicio <= fecha && fin >= fecha) {
                    const shiftNuevo = String(ev.turno_nuevo || '').toUpperCase().trim();
                    if (shiftNuevo === 'N' || shiftNuevo.includes('NOCHE')) {
                        hasNoche = true;
                    }
                }
            });
        }

        // C. Snapshot publicado en caché si existe
        if (!hasNoche && window._adminSnapshotsCache) {
            Object.values(window._adminSnapshotsCache).forEach(snap => {
                if (snap.hotel !== h) return;
                (snap.snapshot_json?.rows || []).forEach(r => {
                    const cell = r.cells?.[fecha] || r.dias?.[fecha];
                    const code = String(cell?.code || cell?.turno || cell?.label || '').toUpperCase().trim();
                    if (code === 'N' || code.includes('NOCHE')) {
                        hasNoche = true;
                    }
                });
            });
        }

        if (!hasNoche) {
            groupedConflicts.CRITICAL.push({
                type: 'COBERTURA',
                hotel: h,
                title: 'Turno Clave sin Cobertura',
                desc: `No hay nadie asignado al turno de Noche en Recepción en ${h} hoy.`,
                suggestion: `Asignar un recepcionista o retén de emergencia para ${h}.`
            });
        }
    });

    // 4. Duplicidad (Solo si hay capacidad definida)
    const shiftsBySlot = {};
    for (const emp of emps) {
        const empTurno = (turnos || []).find(t => (t.empleado_id === emp.id || t.empleado_id === emp.nombre));
        if (empTurno && empTurno.turno && empTurno.turno !== 'D') {
            const key = `${empTurno.turno}_${emp.puesto || 'Recepción'}`;
            if (!shiftsBySlot[key]) shiftsBySlot[key] = [];
            shiftsBySlot[key].push(emp.nombre || emp.id);
        }
    }
    Object.entries(shiftsBySlot).forEach(([key, names]) => {
        const puestoKey = key.split('_')[1];
        const capacidad = window._puestosCapacityMap ? window._puestosCapacityMap[puestoKey] : null;
        
        if (capacidad && names.length > capacidad) {
            groupedConflicts.WARNING.push({
                type: 'DUPLICADO',
                title: 'Exceso de Capacidad',
                desc: `Puesto ${puestoKey} superado (${names.length}/${capacidad}).`,
                suggestion: 'Mover refuerzo a otro hotel o sección.'
            });
        }
    });

    return groupedConflicts;
};

// ==========================================
// 12. PUBLISH TO SUPABASE WORKFLOW
// ==========================================

window.getExcelDiff = () => {
    const original = window._adminExcelBaseOriginalRows || {};
    const edited = window._adminExcelEditableRows || {};
    const changes = [];
    const hotels = Object.keys(edited);

    hotels.forEach(hotel => {
        const editedRows = edited[hotel] || [];
        const originalRows = original[hotel] || [];

        editedRows.forEach(row => {
            const orig = originalRows.find(r => r.weekStart === row.weekStart && r.rowIndex === row.rowIndex);
            if (!orig) return;

            const nameChanged = row.displayName !== orig.displayName;
            const shiftsChanged = row.values.some((v, i) => v !== orig.values[i]);

            if (nameChanged || shiftsChanged) {
                changes.push({ 
                    hotel, 
                    type: 'edit', 
                    row, 
                    orig, 
                    nameChanged, 
                    shiftsChanged,
                    weekStart: row.weekStart,
                    displayName: row.displayName
                });
            }
        });
    });
    return changes;
};

// hasPendingPublicationChanges: compara eventos activos vs ultimo snapshot publicado.
// Devuelve {hasChanges, count, reason, lastSnapshotDate} por hotel/semana.
window.hasPendingPublicationChanges = async function({ weekStart, weekEnd, hotels, snapshots }) {
    const result = { hasChanges: false, count: 0, events: [], reason: '', details: [] };
    try {
        const hotelsToCheck = Array.isArray(hotels) ? hotels : (hotels ? [hotels] : []);

        for (const hotel of hotelsToCheck) {
            // Buscar ultimo snapshot publicado para este hotel/semana
            const snapRes = await window.TurnosDB.client
                .from('publicaciones_cuadrante')
                .select('id, semana_inicio, hotel, created_at, version, estado, snapshot_json')
                .eq('estado', 'activo')
                .eq('hotel', hotel)
                .eq('semana_inicio', weekStart)
                .order('version', { ascending: false })
                .limit(1);
            const lastSnap = snapRes.data?.[0];

            // MÉTODO PRINCIPAL: comparar el snapshot generado ahora con el publicado
            let snapshotDiff = false;
            let pendingCount = 0;

            // Validar que el snapshot publicado tenga contenido real para esta semana,
            // igual que hace getGlobalPendingPublicationStatus con isSnapshotContentValid.
            // Un snapshot con rows vacíos o fechas fuera de rango se trata como inexistente.
            const isSnapContentValid = (snap, wStart) => {
                if (!snap) return false;
                if (snap.semana_inicio) {
                    const dt = new Date(snap.semana_inicio + 'T12:00:00');
                    if (dt.getDay() !== 1) return false; // Solo cuadrantes que empiezan en Lunes
                }
                const savedJson = snap.snapshot_json;
                if (!savedJson) return true; // fallback: sin json â†’ asumir válido (comportamiento legacy)
                const rows = savedJson.rows || savedJson.cuadrante || [];
                if (!Array.isArray(rows) || rows.length === 0) return false;
                const wEnd = window.addIsoDays ? window.addIsoDays(wStart, 6) : wStart;
                return rows.some(r => {
                    const dias = r.dias || r.cells || {};
                    return Object.keys(dias).some(k => k >= wStart && k <= wEnd);
                });
            };
            const effectiveSnap = (lastSnap && isSnapContentValid(lastSnap, weekStart)) ? lastSnap : null;
            if (lastSnap && !effectiveSnap) {
                console.warn('[PENDING_CHECK] Snapshot publicado descartado por contenido inválido/vacío para', hotel, weekStart, 'id:', lastSnap.id);
            }

            if (snapshots) {
                const newSnap = snapshots.find(s => s.hotel_nombre === hotel || s.hotel_id === hotel);
                // El snapshot se guarda en la columna snapshot_json
                const savedSnap = effectiveSnap?.snapshot_json;
                if (!effectiveSnap) {
                    // No hay snapshot previo â†’ siempre hay algo nuevo que publicar
                    snapshotDiff = true;
                    pendingCount = newSnap ? (newSnap.rows || []).length : 1;
                } else if (newSnap && savedSnap) {
                    const employees = (window.empleadosGlobales && window.empleadosGlobales.length)
                        ? window.empleadosGlobales
                        : await window.TurnosDB.getEmpleados();
                    const { baseIndex } = window.buildIndices(employees);
                    
                    const uCtx = window.ShiftResolver.createIdentityContext({
                        baseIndex,
                        employees
                    });
                    const context = {
                        resolveEmployeeId: (id) => window.ShiftResolver.getCanonicalEmployeeId(id, uCtx)
                    };
                    const normNew = window.PublicationSnapshot.normalizePublishedSchedule(newSnap, context);
                    const normSaved = window.PublicationSnapshot.normalizePublishedSchedule(savedSnap, context);
                    
                    if (normNew.complete && normSaved.complete) {
                        const diffs = window.PublicationSnapshot.diffPublishedSchedules(newSnap, savedSnap, context);
                        if (diffs.length > 0) {
                            snapshotDiff = true;
                            pendingCount = diffs.length;
                        }
                    } else {
                        console.warn('[PENDING_CHECK_INCOMPLETE] One or both snapshots are incomplete. newSnap complete:', normNew.complete, 'savedSnap complete:', normSaved.complete);
                        snapshotDiff = true;
                        pendingCount = 1;
                    }

                    // DETECTAR CAMBIO EN EL ORDEN DE FILAS DE EMPLEADOS
                    const orderNew = (newSnap.rows || []).map(r => r.employee_id || r.empleado_id || r.empleado_nombre || r.nombre).join(',');
                    const orderSaved = (savedSnap.rows || []).map(r => r.employee_id || r.empleado_id || r.empleado_nombre || r.nombre).join(',');
                    if (orderNew !== orderSaved) {
                        snapshotDiff = true;
                        pendingCount = Math.max(pendingCount, 1);
                    }
                } else if (newSnap && !savedSnap) {
                    // Snapshot existe pero no tiene datos guardados â†’ publicar de nuevo
                    snapshotDiff = true;
                    pendingCount = (newSnap.rows || []).length;
                }
            } else {
                // Sin snapshots generados, usar el método antiguo de eventos activos
                const ACTIVE_STATES = ['activo','activa','aprobado','aprobada','pendiente'];
                const allEvents = await window.TurnosDB.fetchEventos(weekStart, weekEnd);
                const hotelEvents = (allEvents || []).filter(e => {
                    if (!ACTIVE_STATES.includes(String(e.estado || '').toLowerCase())) return false;
                    const evHotel = String(e.hotel_origen || e.hotel_id || '').trim();
                    return !evHotel || evHotel === hotel;
                });
                const lastPubDate = lastSnap?.created_at ? new Date(lastSnap.created_at) : null;
                const pendingEvents = lastPubDate
                    ? hotelEvents.filter(e => { const d = e.updated_at || e.created_at; return d && new Date(d) > lastPubDate; })
                    : hotelEvents;
                if (pendingEvents.length > 0) {
                    snapshotDiff = true;
                    pendingCount = pendingEvents.length;
                    result.events.push(...pendingEvents);
                }
            }

            result.details.push({
                hotel,
                lastSnapshotId: lastSnap?.id || null,
                lastSnapshotDate: lastSnap?.created_at || null,
                lastSnapshotVersion: lastSnap?.version || null,
                snapshotDiff,
                pendingCount,
                hasPending: snapshotDiff
            });
            if (snapshotDiff) {
                result.hasChanges = true;
                result.count += pendingCount;
            }
        }

        result.reason = result.hasChanges
            ? `${result.count} cambio(s) pendiente(s) de publicar`
            : 'No hay cambios pendientes de publicacion';
        console.log('[PUBLISH_PENDING_CHECK]', {
            weekStart, weekEnd,
            hotels: hotelsToCheck,
            hasChanges: result.hasChanges,
            count: result.count,
            details: result.details
        });
    } catch (err) {
        console.error('[PUBLISH_PENDING_CHECK] Error:', err);
        // En caso de error, permitir publicar (fail-open para no bloquear al admin)
        result.hasChanges = true;
        result.reason = 'No se pudo verificar cambios pendientes (permitiendo publicar)';
    }
    return result;
};

window.showPublishPreview = async () => {
    // Sincronizar contexto si se invoca desde Gestión Excel
    const activeSec = document.querySelector('.section.active')?.id || '';
    if (activeSec === 'section-excel') {
        const excelHotel = $('#excelHotel')?.value;
        if (excelHotel && $('#prevHotel')) $('#prevHotel').value = excelHotel;
        const excelDate = $('#excelDateStart')?.value;
        if (excelDate) window._previewDate = excelDate;

        if (window.pendingChangesCount > 0) {
            const saveBefore = confirm(`Tienes ${window.pendingChangesCount} cambio(s) en Modo Excel sin guardar en la base de datos. ¿Deseas guardarlos automáticamente antes de publicar?`);
            if (saveBefore) {
                await window.saveTurnosBaseDirect();
            }
        }
    }

    // 1. Identificar rango y hotel
    const hotelSel = $('#prevHotel')?.value || 'all';
    const rawDate = window._previewDate || $('#excelDateStart')?.value;
    if (!rawDate) {
        alert('Por favor, selecciona una semana primero.');
        return;
    }
    const base = new Date(rawDate + 'T12:00:00');
    const weekStart = window.isoDate(window.getMonday(base));
    const weekEnd = window.addIsoDays(weekStart, 6);

    // 2. Generar Snapshot Preview (Sin guardar)
    // IMPORTANTE: Siempre invalidar el caché antes de publicar para que los datos sean frescos.
    // El caché de la Vista Previa puede estar desactualizado respecto a la BD real.
    if (window.invalidatePreviewSnapshotCache) window.invalidatePreviewSnapshotCache('pre_publish_fresh');
    window.__lastGlobalStatus = null;
    let snapshots = [];
    try {
        snapshots = await window.buildPublicationSnapshotPreview(weekStart, hotelSel);
    } catch (e) {
        alert('Error al generar la previsualización del snapshot: ' + e.message);
        return;
    }

    if (snapshots.length === 0) {
        alert('No hay datos operativos para publicar en esta selección.');
        return;
    }

    // 2.5. Verificar cambios pendientes de publicacion
    const hotelsInPreview = snapshots.map(s => s.hotel_nombre || s.hotel_id);
    const pendingResult = await window.hasPendingPublicationChanges({
        weekStart, weekEnd,
        hotels: hotelsInPreview,
        snapshots: snapshots
    });

    // 3. Validar Snapshot (Bloqueante)
    const validation = await window.validatePublicationSnapshot(snapshots);
    
    // 4. Crear Modal de Publicación
    const modalId = 'publishPreviewModal';
    let modal = document.getElementById(modalId);
    if (!modal) {
        modal = document.createElement('div');
        modal.id = modalId;
        modal.className = 'drawer-overlay';
        modal.style.zIndex = '9999';
        document.body.appendChild(modal);
    }

    const hotelSummary = snapshots.map(s => `
        <div style="background: white; padding: 16px; border-radius: 12px; border: 1px solid #e2e8f0; margin-bottom: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <span style="font-weight: 800; color: #0f172a;">${s.hotel_nombre}</span>
                <span style="background: #f1f5f9; padding: 4px 10px; border-radius: 20px; font-size: 0.75rem; font-weight: 700;">${s.rows.length} filas</span>
            </div>
        </div>
    `).join('');

    const validationHtml = validation.ok 
        ? `<div style="background: #f0fdf4; border: 1px solid #bbf7d0; color: #15803d; padding: 16px; border-radius: 12px; margin-bottom: 24px; display: flex; align-items: center; gap: 12px;">
             <i class="fas fa-check-circle" style="font-size: 1.2rem;"></i>
             <div>
                <strong style="display: block;">Integridad Validada</strong>
                <span style="font-size: 0.85rem;">El snapshot cumple con todas las reglas de protección.</span>
             </div>
           </div>`
        : `<div style="background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 16px; border-radius: 12px; margin-bottom: 24px;">
             <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 12px;">
                <i class="fas fa-times-circle" style="font-size: 1.2rem;"></i>
                <strong>Errores Críticos Detectados</strong>
             </div>
             <ul style="margin: 0; padding-left: 20px; font-size: 0.85rem; line-height: 1.5;">
                ${validation.errors.map(e => `<li>${e}</li>`).join('')}
             </ul>
           </div>`;

    const warningsHtml = validation.warnings.length > 0
        ? `<div style="background: #fffbeb; border: 1px solid #fef3c7; color: #b45309; padding: 16px; border-radius: 12px; margin-bottom: 24px;">
             <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 8px;">
                <i class="fas fa-exclamation-triangle" style="font-size: 1.1rem;"></i>
                <strong style="font-size: 0.9rem;">Advertencias de Cobertura</strong>
             </div>
             <ul style="margin: 0; padding-left: 20px; font-size: 0.8rem; opacity: 0.9;">
                ${validation.warnings.slice(0, 5).map(w => `<li>${w}</li>`).join('')}
                ${validation.warnings.length > 5 ? `<li>... y ${validation.warnings.length - 5} avisos más.</li>` : ''}
             </ul>
           </div>`
        : '';

    const publishNoteHtml = pendingResult.hasChanges
        ? `<div style="background: #eff6ff; border: 1px solid #dbeafe; padding: 16px; border-radius: 12px; font-size: 0.85rem; color: #1e40af;">
                    <strong>Nota:</strong> Al publicar, se creará una versión inmutable (Snapshot) que será la única fuente de verdad para el Cuadrante Público. Los cambios locales en el Excel también se sincronizarán con la base de datos.
                </div>`
        : `<div style="background: #f8fafc; border: 1px solid #e2e8f0; padding: 16px; border-radius: 12px; font-size: 0.85rem; color: #475569;">
                    No se creará una nueva publicación porque la semana seleccionada ya coincide con el snapshot activo.
                </div>`;

    const publishButtonHtml = pendingResult.hasChanges ? `
                <button id="btnConfirmPublish" 
                        onclick="window.publishToSupabase()" 
                        ${(!validation.ok) ? 'disabled style="opacity: 0.5; cursor: not-allowed;"' : ''}
                        style="padding: 12px 32px; border: none; border-radius: 12px; background: #3b82f6; color: white; font-weight: 800; cursor: pointer; box-shadow: 0 4px 10px rgba(59, 130, 246, 0.3);">
                    Confirmar y Publicar
                </button>` : '';

    modal.innerHTML = `
        <div class="drawer-content" style="max-width: 600px; padding: 0; border-radius: 24px; overflow: hidden; background: #f8fafc;">
            <header style="padding: 24px 32px; background: #0f172a; color: white;">
                <h2 style="margin: 0; font-size: 1.25rem;">🚀 Publicar Snapshot de Turnos</h2>
                <p style="margin: 4px 0 0 0; font-size: 0.85rem; opacity: 0.8;">Semana del ${weekStart} al ${weekEnd}</p>
            </header>
            
            <div style="padding: 32px; overflow-y: auto; max-height: 65vh;">
                ${validationHtml}
                ${warningsHtml}
                ${!pendingResult.hasChanges ? `
                <div style="background: #f0f9ff; border: 1px solid #bae6fd; color: #0369a1; padding: 16px; border-radius: 12px; margin-bottom: 24px; display: flex; align-items: center; gap: 12px;">
                    <i class="fas fa-info-circle" style="font-size: 1.2rem;"></i>
                    <div>
                        <strong style="display: block;">Sin cambios pendientes de publicaci\u00f3n</strong>
                        <span style="font-size: 0.85rem;">La semana seleccionada ya est\u00e1 publicada y no existen cambios activos nuevos.</span>
                    </div>
                </div>` : (pendingResult.count > 0 ? `
                <div style="background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; padding: 16px; border-radius: 12px; margin-bottom: 24px; display: flex; align-items: center; gap: 12px;">
                    <i class="fas fa-sync-alt" style="font-size: 1.1rem;"></i>
                    <div>
                        <strong style="display: block;">Cambios pendientes: ${pendingResult.count}</strong>
                        <span style="font-size: 0.85rem;">${pendingResult.reason}</span>
                    </div>
                </div>` : '')}

                <section style="margin-bottom: 24px;">
                    <h3 style="font-size: 0.85rem; font-weight: 800; color: #64748b; text-transform: uppercase; margin-bottom: 12px; letter-spacing: 0.05em;">Hoteles Incluidos</h3>
                    ${hotelSummary}
                </section>

                ${publishNoteHtml}
                <div style="display:none; background: #eff6ff; border: 1px solid #dbeafe; padding: 16px; border-radius: 12px; font-size: 0.85rem; color: #1e40af;">
                    <strong>Nota:</strong> Al publicar, se creará una versión inmutable (Snapshot) que será la única fuente de verdad para el Cuadrante Público. Los cambios locales en el Excel también se sincronizarán con la base de datos.
                </div>
            </div>

            <footer style="padding: 24px 32px; background: white; border-top: 1px solid #e2e8f0; display: flex; justify-content: flex-end; gap: 12px;">
                <button onclick="document.getElementById('${modalId}').classList.remove('open')" style="padding: 12px 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: white; font-weight: 700; cursor: pointer; color: #64748b;">Cancelar</button>
                ${publishButtonHtml}
                <button data-legacy-hidden-publish-button="true" 
                        onclick="window.publishToSupabase()" 
                        ${(!validation.ok) ? 'disabled style="opacity: 0.5; cursor: not-allowed;"' : ''}
                        style="display:none; padding: 12px 32px; border: none; border-radius: 12px; background: #3b82f6; color: white; font-weight: 800; cursor: pointer; box-shadow: 0 4px 10px rgba(59, 130, 246, 0.3);">
                    ${pendingResult.hasChanges ? "Confirmar y Publicar" : "Volver a Publicar Semana"}
                </button>
            </footer>
        </div>
    `;

    modal.classList.add('open');
};

// cloneExcelRows: deep clone seguro para filas Excel/Snapshot.
// Preserva turno, code, label, icons, changed, intercambio, sustitucion,
// empleado_id, hotel, fecha, semana_inicio, cells y todos los demas campos.
window.cloneExcelRows = window.cloneExcelRows || function cloneExcelRows(rows) {
    const data = rows != null ? rows : {};
    try {
        if (typeof structuredClone === 'function') return structuredClone(data);
        return JSON.parse(JSON.stringify(data));
    } catch (_cloneErr) {
        if (Array.isArray(data)) return data.map(r => Object.assign({}, r));
        if (typeof data === 'object') {
            const out = {};
            Object.keys(data).forEach(k => {
                out[k] = Array.isArray(data[k]) ? data[k].map(r => Object.assign({}, r)) : data[k];
            });
            return out;
        }
        return data;
    }
};

window.publishToSupabase = async () => {
    const btn = document.getElementById('btnConfirmPublish');
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Publicando...';
        btn.style.opacity = '0.7';
    }

    // [PUBLISH_CLONE_CHECK]
    console.log('[PUBLISH_CLONE_CHECK]', {
        'typeof window.cloneExcelRows': typeof window.cloneExcelRows,
        'typeof window._adminExcelEditableRows': typeof window._adminExcelEditableRows,
        hasEditableRows: window._adminExcelEditableRows != null
    });

    try {
        const hotelSel = ($('#prevHotel'))?.value || 'all';
        const rawDate = window._previewDate;
        const base = new Date(rawDate + 'T12:00:00');
        const weekStart = window.isoDate(window.getMonday(base));

        // 1. Generar Snapshots finales (preservando el preview visual revisado por el usuario)
        const snapshots = await window.buildPublicationSnapshotPreview(weekStart, hotelSel);
        const weekEnd = window.addIsoDays(weekStart, 6);
        const pendingResult = await window.hasPendingPublicationChanges({
            weekStart,
            weekEnd,
            hotels: snapshots.map(s => s.hotel_nombre || s.hotel_id),
            snapshots
        });
        if (!pendingResult.hasChanges) {
            alert('No se ha publicado nada: la semana seleccionada ya coincide con el snapshot activo.');
            document.getElementById('publishPreviewModal')?.classList.remove('open');
            if (btn) {
                btn.disabled = false;
                btn.textContent = 'Confirmar y Publicar';
                btn.style.opacity = '1';
            }
            return;
        }
        
        // 2. Sincronizar cambios de Excel (turnos crudos)
        const changes = window.getExcelDiff ? window.getExcelDiff() : [];
        if (changes.length > 0) {
            const flatData = [];
            changes.forEach(c => {
                const dates = window.getFechasSemana(c.weekStart);
                dates.forEach((f, i) => {
                    if (c.row.values[i] !== c.orig.values[i]) {
                        flatData.push({
                            empleado_id: c.displayName,
                            fecha: f,
                            turno: c.row.values[i] || '',
                            tipo: 'NORMAL',
                            hotel_id: c.hotel
                        });
                    }
                });
            });
            if (flatData.length > 0) {
                await window.TurnosDB.bulkUpsert(flatData);
                await window.TurnosDB.insertLog({
                    cambios_totales: flatData.length,
                    empleados_afectados: new Set(changes.map(c => c.displayName)).size,
                    estado: 'ok'
                });
            }
        }

        // 3. Guardar Snapshots en publicaciones_cuadrante
        for (const snap of snapshots) {
            await window.TurnosDB.publishCuadranteSnapshot({
                semanaInicio: snap.week_start,
                semanaFin: snap.week_end,
                hotel: snap.hotel_id,
                snapshot: snap,
                resumen: { emps: snap.rows.length },
                usuario: 'ADMIN'
            });
        }

        // 4. Actualizar estado local
        window._adminExcelBaseOriginalRows = window.cloneExcelRows(window._adminExcelEditableRows);
        if (window.invalidatePreviewSnapshotCache) window.invalidatePreviewSnapshotCache('publication_completed');
        // Limpiar caché del status global para que el dashboard re-consulte Supabase con los nuevos snapshots
        window.__lastGlobalStatus = null;
        
        if (window.__publishBannerState) { window.__publishBannerState.successAt = new Date().toISOString(); window.__publishBannerState.errors = []; }
        alert('Publicación completada con éxito.');
        document.getElementById('publishPreviewModal')?.classList.remove('open');
        
        window.renderExcelView();
        window.renderPreview();
        // Pequeño delay para que Supabase propague el nuevo snapshot antes de re-consultar
        setTimeout(() => window.renderDashboard(), 900);

    } catch (error) {
        console.error('Error en publicación:', error);
        alert('Error al publicar: ' + error.message);
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Confirmar y Publicar';
            btn.style.opacity = '1';
        }
    }
};

window.validatePublishChanges = (changes) => {
    const errors = [];
    const validShifts = new Set(['M', 'T', 'N', 'D', 'VAC', 'BAJA', 'PERM', '']);

    changes.forEach(c => {
        // 1. Empleados sin ID
        if (!c.displayName || c.displayName === '?' || c.displayName.length < 2) {
            errors.push(`Empleado con nombre inválido en ${c.weekStart}: "${c.displayName}"`);
        }

        // 2. Fechas inconsistentes (ya se filtran en ExcelLoader pero re-verificamos)
        if (!c.weekStart || isNaN(new Date(c.weekStart).getTime())) {
            errors.push(`Fecha de semana inválida para ${c.displayName}: ${c.weekStart}`);
        }

        // 3. Turnos inválidos
        c.row.values.forEach((v, idx) => {
            const vNorm = String(v || '').toUpperCase().trim();
            if (vNorm && !validShifts.has(vNorm) && !vNorm.includes('x ï¸')) {
                // Permitimos valores que no estén en el set si son descriptivos, 
                // pero alertamos si parecen basura
                if (vNorm.length > 10) errors.push(`Turno sospechoso en ${c.weekStart} (${c.displayName}): ${vNorm}`);
            }
        });
    });

    return errors;
};

// [REPLACED] Old validateSystemHealth (V1, schema: OK/CRITICAL/WARNING) removed.
// The authoritative definition is window.validateSystemHealth (schema: ok/criticals/warnings)
// defined in the DASHBOARD section below. JS last-write wins, but having two definitions
// is confusing — the V1 below is superseded by the V2 in the dashboard block.


window.buildPublicationSnapshotPreview = async (weekStart, hotelName = 'all') => {
        if (window.loadV9ExcelOrderMap) await window.loadV9ExcelOrderMap();
        const cache = window._lastRenderedPreviewSnapshotSource;
        const hotels = await window.TurnosDB.getHotels();
        const hotelsToProcess = hotelName === 'all' ? hotels : [hotelName];
        
        const snapshots = [];
        const weekEnd = window.addIsoDays(weekStart, 6);
        const dates = [0,1,2,3,4,5,6].map(i => window.addIsoDays(weekStart, i));

        for (const hName of hotelsToProcess) {
            // Intentar recuperar del cache del render actual
            let hotelData = null;
            const isCacheValid = cache && 
                                 cache.hoteles && 
                                 cache.semana_inicio === weekStart && 
                                 cache.hotelName === hotelName &&
                                 cache.revision === window._previewCacheRevision;
            if (isCacheValid) {
                const found = cache.hoteles.find(h => h.hotel === hName);
                if (found) hotelData = found.empleados;
            }

            // Si no hay cache (o forzamos reconstrucción), regenerar modelo fiel
            if (!hotelData) {
                const profiles = await window.TurnosDB.getEmpleados();
                const excelSource = await window.loadAdminExcelSourceRows();
                let weekExcelRows = [...((excelSource[hName] || []).filter(r => r.weekStart === weekStart))];
                const { rows: data } = await window.TurnosDB.fetchRangoCalculado(weekStart, weekEnd);
                const eventos = await window.TurnosDB.fetchEventos(weekStart, weekEnd);
                // También actualizar eventosGlobales para que el resto de la UI sea consistente
                if (eventos && eventos.length) window.eventosGlobales = eventos;

                // --- GENERAR SOURCE ROWS SINTÉTICOS SI NO HAY EXCEL ---
                if (weekExcelRows.length === 0) {
                    const hotelDataDb = (data || []).filter(r => r.hotel_id === hName);
                    const empsFromTurnos = hotelDataDb.map(r => r.empleado_id);
                    const empsFromEvents = (eventos || []).filter(ev => {
                        if (window.normalizeEstado && window.normalizeEstado(ev.estado) === 'anulado') return false;
                        if (window.eventoPerteneceAHotel && !window.eventoPerteneceAHotel(ev, hName)) return false;
                        const evStart = window.normalizeDate ? window.normalizeDate(ev.fecha_inicio) : (ev.fecha_inicio || '');
                        const evEnd = window.normalizeDate ? window.normalizeDate(ev.fecha_fin || ev.fecha_inicio) : (ev.fecha_fin || ev.fecha_inicio || '');
                        return evStart <= weekEnd && evEnd >= weekStart;
                    }).map(ev => ev.empleado_id || ev.titular_id || ev.participante_a || ev.empleado).filter(Boolean);

                    let empsInHotel = [...new Set([...empsFromTurnos, ...empsFromEvents])].filter(empId => {
                        const normEmp = window.normalizeId ? window.normalizeId(empId) : String(empId || '').toLowerCase();
                        const hasTurnos = hotelDataDb.some(r => (window.normalizeId ? window.normalizeId(r.empleado_id) : String(r.empleado_id || '').toLowerCase()) === normEmp);
                        if (hasTurnos) return true;
                        // Si no tiene turnos directos, solo incluir si tiene una ausencia relevante en este hotel (VAC/BAJA/PERM)
                        const hasRelevantEvent = (eventos || []).some(ev => {
                            if (window.normalizeEstado && window.normalizeEstado(ev.estado) === 'anulado') return false;
                            if (window.eventoPerteneceAHotel && !window.eventoPerteneceAHotel(ev, hName)) return false;
                            const evStart = window.normalizeDate ? window.normalizeDate(ev.fecha_inicio) : (ev.fecha_inicio || '');
                            const evEnd = window.normalizeDate ? window.normalizeDate(ev.fecha_fin || ev.fecha_inicio) : (ev.fecha_fin || ev.fecha_inicio || '');
                            if (!(evStart <= weekEnd && evEnd >= weekStart)) return false;
                            const t = window.normalizeTipo ? window.normalizeTipo(ev.tipo) : String(ev.tipo || '').toUpperCase();
                            if (!['VAC', 'BAJA', 'PERM', 'PERMISO', 'FORMACION'].includes(t) && !window.isOtraAusencia?.(ev)) return false;
                            const tId = window.normalizeId ? window.normalizeId(ev.empleado_id || ev.titular_id) : String(ev.empleado_id || '').toLowerCase();
                            return tId === normEmp;
                        });
                        if (hasRelevantEvent) return true;
                        if (weekStart < '2026-10-26') {
                            const p = (profiles || []).find(prof => {
                                const nId = window.normalizeId ? window.normalizeId(prof.id) : String(prof.id || '').toLowerCase();
                                const nNom = window.normalizeId ? window.normalizeId(prof.nombre) : String(prof.nombre || '').toLowerCase();
                                const nInt = window.normalizeId ? window.normalizeId(prof.id_interno) : String(prof.id_interno || '').toLowerCase();
                                return nId === normEmp || nNom === normEmp || nInt === normEmp;
                            });
                            if (p) {
                                const pHotel = window.normalizeId ? window.normalizeId(p.hotel_id) : String(p.hotel_id || '').toLowerCase();
                                const curHotel = window.normalizeId ? window.normalizeId(hName) : String(hName || '').toLowerCase();
                                if (pHotel === curHotel) return true;
                            }
                            return false;
                        }
                        const p = (profiles || []).find(prof => {
                            const nId = window.normalizeId ? window.normalizeId(prof.id) : String(prof.id || '').toLowerCase();
                            const nNom = window.normalizeId ? window.normalizeId(prof.nombre) : String(prof.nombre || '').toLowerCase();
                            const nInt = window.normalizeId ? window.normalizeId(prof.id_interno) : String(prof.id_interno || '').toLowerCase();
                            return nId === normEmp || nNom === normEmp || nInt === normEmp;
                        });
                        if (p) {
                            const pHotel = window.normalizeId ? window.normalizeId(p.hotel_id) : String(p.hotel_id || '').toLowerCase();
                            const curHotel = window.normalizeId ? window.normalizeId(hName) : String(hName || '').toLowerCase();
                            if (pHotel && pHotel !== curHotel) {
                                const asignados = String(p.hoteles_asignados || '').toLowerCase();
                                if (!asignados.includes(curHotel)) return false;
                            }
                        }
                        return true;
                    });
                    if (empsInHotel.length === 0 && profiles && profiles.length > 0) {
                        const normH = window.normalizeId ? window.normalizeId(hName) : String(hName).toLowerCase();
                        empsInHotel = profiles.filter(p => {
                            const assigned = Array.isArray(p.hoteles_asignados) ? p.hoteles_asignados : String(p.hoteles_asignados || p.hotel_id || p.hotel || '').split(/[,;|]/);
                            return assigned.map(h => window.normalizeId ? window.normalizeId(h) : String(h).toLowerCase()).some(h => h === normH || h.includes(normH) || normH.includes(h));
                        }).map(p => p.id);
                    }

                    if (empsInHotel.length > 0) {
                        empsInHotel.forEach((empId, idx) => {
                            const empProfile = (profiles || []).find(p => p.id === empId || p.nombre === empId || p.id_interno === empId);
                            const norm = window.normalizeId || ((v) => String(v || '').trim().toLowerCase());
                            const empAliases = new Set([
                                norm(empId),
                                norm(empProfile?.id),
                                norm(empProfile?.nombre),
                                norm(empProfile?.id_interno),
                                norm(empProfile?.uuid)
                            ].filter(Boolean));
                            const row = {
                                empleadoId: empId,
                                displayName: empProfile?.nombre || empId,
                                rowIndex: empProfile?.orden ?? empProfile?.display_order ?? empProfile?.sort_order ?? idx,
                                weekStart: weekStart,
                                values: dates.map(c => {
                                    const found = hotelDataDb.find(r => r.fecha === c && empAliases.has(norm(r.empleado_id)));
                                    return found ? found.turno : null;
                                })
                            };
                            weekExcelRows.push(row);
                        });
                    }
                }

                const previewModel = window.createPuestosPreviewModel({
                    hotel: hName,
                    dates: dates,
                    sourceRows: weekExcelRows,
                    rows: data.filter(r => r.hotel_id === hName),
                    allRows: data,
                    eventos,
                    employees: profiles
                });

                if (previewModel.puestos.length === 0) continue;

                const emps = previewModel.getEmployees();
                const seen = new Set();
                const deduplicated = emps.filter(e => {
                    const key = e.employee_id;
                    if (seen.has(key)) return false;
                    const hasActivity = dates.some(d => {
                        const resolved = previewModel.getTurnoEmpleado(e.employee_id, d);
                        if (!resolved) return false;
                        if (resolved.incidencia || resolved.isAbsent) return true;
                        const t = String(resolved.turno || resolved.turnoFinal || '').trim();
                        return t && t !== '—' && t !== '-' && t !== '\u2014';
                    });
                    if (!hasActivity && !e.isAbsentInformative && e.rowType !== 'ausencia_informativa') return false;
                    seen.add(key);
                    return true;
                });

                // APLICAR ORDEN MANUAL PERSONALIZADO EN SNAPSHOT PARA PUBLICACIÓN FIEL 1:1
                const manualOrderKeyPub = 'admin_custom_order_' + hName + '_' + weekStart;
                let manualOrderPub = null;
                try {
                    const rawCustom = localStorage.getItem(manualOrderKeyPub);
                    if (rawCustom) manualOrderPub = JSON.parse(rawCustom);
                } catch (_) {}

                if (Array.isArray(manualOrderPub) && manualOrderPub.length > 0) {
                    deduplicated.sort((a, b) => {
                        const isAbsA = a.rowType === 'ausencia_informativa' || a.isAbsentInformative ? 1 : 0;
                        const isAbsB = b.rowType === 'ausencia_informativa' || b.isAbsentInformative ? 1 : 0;
                        if (isAbsA !== isAbsB) return isAbsA - isAbsB;

                        const idxA = window.findManualOrderIndex ? window.findManualOrderIndex(manualOrderPub, a) : -1;
                        const idxB = window.findManualOrderIndex ? window.findManualOrderIndex(manualOrderPub, b) : -1;
                        const posA = idxA !== -1 ? idxA : 999;
                        const posB = idxB !== -1 ? idxB : 999;
                        if (posA !== posB) return posA - posB;
                        return (a.puestoOrden || 0) - (b.puestoOrden || 0);
                    });
                    deduplicated.forEach((emp, i) => {
                        emp.puestoOrden = (emp.rowType === 'ausencia_informativa' || emp.isAbsentInformative ? 1000 : 100) + i;
                        emp.orden = emp.puestoOrden;
                    });
                }

                hotelData = deduplicated.map((emp, idx) => {
                    const daysMap = {};
                    dates.forEach(fecha => {
                        // REGLA DE ORO V12.1: Siempre resolver para el ID del ocupante de esta fila (emp.employee_id).
                        // El motor (getTurnoEmpleadoExtended) ya se encarga de heredar el turno del titular
                        // si este empleado es un sustituto. Si resolvemos para el titular, obtendríamos
                        // su incidencia (VAC/BAJA), lo cual es incorrecto para la fila operativa del sustituto.
                        const resolveId = emp.employee_id;
                                                const resolved = previewModel.getTurnoEmpleado(resolveId, fecha);
                        
                        // DEBUG LOG for Natalio (Tuesday 28/04/26)
                        if (fecha === '2026-04-28' && (resolveId === 'EMP-0006' || String(resolveId).includes('Natalio'))) {
                            console.log('[PIN_DEBUG snapshot] Natalio 2026-04-28', {
                                turno: resolved.turno,
                                icon: resolved.icon,
                                icons: resolved.icons,
                                cambio: resolved.cambio,
                                isCoverageMarker: resolved.isCoverageMarker
                            });
                        }

                        const visual = window.TurnosRules ? window.TurnosRules.describeCell(resolved) : { label: resolved.turno, icons: resolved.icons || [] };
                        
                        // B4 FIX: Garantizar códigos canónicos para ausencias.
                        const absCode = resolved.incidencia
                            ? (resolved.incidencia === 'PERMISO' ? 'PERM'
                               : resolved.incidencia === 'FORMACION' ? 'FORM'
                               : resolved.incidencia === 'BAJA' ? 'BAJA'
                               : resolved.incidencia === 'VAC' ? 'VAC'
                               : resolved.incidencia)
                            : null;

                        daysMap[fecha] = {
                            label: visual.label || absCode || resolved.turno || '',
                            code: absCode || resolved.turno || '',
                            icons: (visual.icons && visual.icons.length > 0) ? visual.icons : (visual.icon ? [visual.icon] : (resolved.icon ? [resolved.icon] : (resolved.icons || []))),
                            type: resolved.incidencia || 'NORMAL',
                            changed: !!resolved.cambio,
                            isAbsence: !!resolved.incidencia,
                            isRefuerzo: !!resolved.isRefuerzo,
                            titular_cubierto: resolved.coversEmployeeId || resolved.sustituyeA || null,
                            incidenciaCubierta: resolved.coveredType || resolved.incidenciaCubierta || null,
                            sustituto: resolved.coveredByEmployeeId || resolved.sustituidoPor || null,
                            origen: resolved.origen || 'base',
                            horario: resolved.horario || visual.horario || null,
                            title: visual.title || resolved.title || ''
                        };
                    });
                    
                    const profile = profiles.find(p => window.normalizeId(p.id) === window.normalizeId(emp.employee_id) || window.normalizeId(p.nombre) === window.normalizeId(emp.employee_id));
                    
                    return {
                        rowType: emp.rowType || 'operativo',
                        puestoOrden: emp.puestoOrden || (idx + 1),
                        nombreVisible: emp.nombre || emp.employee_id,
                        nombre: emp.nombre || emp.employee_id, // Alias legacy
                        empleado_id: emp.employee_id,
                        titularOriginalId: emp.titularOriginalId,
                        cells: daysMap,
                        dias: daysMap, // Alias legacy
                        // Metadatos adicionales para el index
                        tipo_personal: profile?.tipo_personal || null,
                        puesto: profile?.puesto || null,
                        excludeCounters: window.isEmpleadoOcasionalOApoyo && window.isEmpleadoOcasionalOApoyo(profile),
                        origenOrden: emp.origenOrden || null,
                        evento_id: emp.evento_id || null
                    };
                });
            } else {
                // TAREA CODEX: El cache debe preservar la integridad estructural de V12
                hotelData = hotelData.map(emp => ({
                    ...emp,
                    rowType: emp.rowType || 'operativo',
                    puestoOrden: emp.puestoOrden || emp.orden || 999,
                    orden: emp.orden || emp.puestoOrden || 999,
                    nombreVisible: emp.nombreVisible || emp.nombre,
                    nombre: emp.nombre,
                    cells: emp.cells || emp.dias,
                    dias: emp.cells || emp.dias
                }));
            }

            // GARANTIZAR ORDEN 1..N EN EL SNAPSHOT FINAL:
            // Respetar estrictamente el orden del array visual (que refleja la vista previa y cualquier reordenación manual)
            if (Array.isArray(hotelData)) {
                hotelData.forEach((emp, i) => {
                    const isAbs = emp.rowType === 'ausencia_informativa' || emp.isAbsentInformative || emp.isAbsence;
                    emp.puestoOrden = isAbs ? (1000 + i + 1) : (i + 1);
                    emp.orden = emp.puestoOrden;
                });
            }

            snapshots.push({
                hotel_id: hName,
                hotel_nombre: hName,
                week_start: weekStart,
                week_end: weekEnd,
                source: 'admin_preview_resolved',
                rows: hotelData
            });
        }
        return snapshots;
    };

    /**
     * TAREA CODEX: Validaciones bloqueantes antes de publicar.
     * Retorna { ok: boolean, errors: [] }
     */
    window.validatePublicationSnapshot = async (snapshots) => {
    const errors = [];
    const warnings = [];

    for (const snap of snapshots) {
        const hName = snap.hotel_nombre;
        const wStart = snap.week_start || snap.semana_inicio || '';
        const wEnd   = snap.week_end   || snap.semana_fin   || '';
        const snapHotelId = snap.hotel_id || snap.hotel || snap.hotel_nombre || '';

        const events = await window.TurnosDB.fetchEventos(wStart, wEnd);
        const employees = (window.empleadosGlobales && window.empleadosGlobales.length)
            ? window.empleadosGlobales
            : (window._employeeLineModels || []);

        // Build rowMap: normalizedKey -> row
        const rowMap = new Map();

        // Construir índice de aliases usando buildIndices para resolver "Sandra" â†’ UUID, etc.
        const { baseIndex: _aliasIndex } = window.buildIndices ? window.buildIndices(employees) : { baseIndex: { aliasesEmpleado: new Map() } };
        const aliasMap = _aliasIndex.aliasesEmpleado; // nombre_normalizado â†’ id_normalizado

        // Función helper: encontrar el empProfile siendo tolerante con nombres abreviados (S. Sánchez â‰ˆ Sandra Sánchez)
        const findEmpProfile = (rawId, rawName) => {
            const norm = window.normalizeId || ((v) => String(v || '').trim().toLowerCase());
            const nRawId = norm(rawId);
            const nRawName = norm(rawName);

            if (!nRawId && !nRawName) return null;

            // 1. Búsqueda exacta por id, nombre, id_interno, legacy_id o uuid
            let found = (employees || []).find(emp =>
                (nRawId && (norm(emp.id) === nRawId || norm(emp.id_interno) === nRawId || norm(emp.legacy_id) === nRawId || norm(emp.uuid) === nRawId)) ||
                (nRawName && (norm(emp.nombre) === nRawName || norm(emp.id) === nRawName || norm(emp.id_interno) === nRawName))
            );
            if (found) return found;

            // 2. Buscar via aliasMap
            if (nRawName) {
                const idViaAlias = aliasMap.get(nRawName);
                if (idViaAlias) {
                    found = (employees || []).find(emp => norm(emp.id) === idViaAlias || norm(emp.id_interno) === idViaAlias);
                    if (found) return found;
                }
            }
            if (nRawId) {
                const idViaAliasRawId = aliasMap.get(nRawId);
                if (idViaAliasRawId) {
                    found = (employees || []).find(emp => norm(emp.id) === idViaAliasRawId || norm(emp.id_interno) === idViaAliasRawId);
                    if (found) return found;
                }
            }

            // 3. Reconocimiento de nombres abreviados tipo "S. Sánchez" o "S Sánchez" <-> "Sandra Sánchez"
            if (nRawName) {
                // Caso A: Inicial + Apellido (ej. "S. Sánchez" -> initial: "s", surname: "sanchez")
                const abbrMatch = nRawName.match(/^([a-z])[\s.]+(.+)$/i);
                if (abbrMatch) {
                    const initial = abbrMatch[1].toLowerCase();
                    const surname = abbrMatch[2].trim().toLowerCase();
                    found = (employees || []).find(emp => {
                        const n = norm(emp.nombre || '');
                        return n.startsWith(initial) && (n.includes(surname) || surname.includes(n));
                    });
                    if (found) return found;
                }

                // Caso B: Nombre + Inicial (ej. "Sandra S.")
                const abbrEndMatch = nRawName.match(/^(.+)[\s.]+([a-z])\.?$/i);
                if (abbrEndMatch) {
                    const firstName = abbrEndMatch[1].trim().toLowerCase();
                    const initial = abbrEndMatch[2].toLowerCase();
                    found = (employees || []).find(emp => {
                        const n = norm(emp.nombre || '');
                        return (n.startsWith(firstName) || n.includes(firstName)) && n.split(/\s+/).some(part => part.startsWith(initial));
                    });
                    if (found) return found;
                }

                // Caso C: Coincidencia por tokens / palabras (ej. "Sandra" en "Sandra Sánchez", o "Sánchez" en "Sandra Sánchez")
                const tokens = nRawName.split(/[\s.]+/).filter(t => t.length > 1);
                if (tokens.length > 0) {
                    found = (employees || []).find(emp => {
                        const n = norm(emp.nombre || '');
                        return tokens.some(tok => n.startsWith(tok) || n.includes(tok));
                    });
                    if (found) return found;
                }
            }

            return null;
        };

        (snap.rows || []).forEach(row => {
            const rawName = row.empleado || row.nombreVisible || row.nombre || row.employeeName || '';
            const keyName = window.normalizePersonKey(rawName);
            if (keyName && !rowMap.has(keyName)) rowMap.set(keyName, row);
            const rawId = row.empleado_id || row.employee_id || '';
            const keyId = window.normalizePersonKey(rawId);
            if (keyId && keyId !== keyName && !rowMap.has(keyId)) rowMap.set(keyId, row);

            // Enriquecer con todos los identificadores del perfil del empleado (incluyendo aliases y primer nombre)
            const empProfile = findEmpProfile(rawId, rawName);
            if (empProfile) {
                // Todos los nombres y variantes del empleado como claves del rowMap
                const fullName = empProfile.nombre || '';
                // Nombre completo
                const keyNombreEmp = window.normalizePersonKey(fullName);
                if (keyNombreEmp && !rowMap.has(keyNombreEmp)) rowMap.set(keyNombreEmp, row);
                // Primer nombre como alias (ej. "Sandra" de "Sandra Sánchez")
                const firstName = fullName.split(/[\s.]+/)[0];
                if (firstName) {
                    const keyFirst = window.normalizePersonKey(firstName);
                    if (keyFirst && keyFirst.length > 1 && !rowMap.has(keyFirst)) rowMap.set(keyFirst, row);
                }
                // id_interno (ej. EMP-0017)
                if (empProfile.id_interno) {
                    const keyInterno = window.normalizePersonKey(empProfile.id_interno);
                    if (keyInterno && !rowMap.has(keyInterno)) rowMap.set(keyInterno, row);
                }
                // legacy_id si existe
                if (empProfile.legacy_id) {
                    const keyLegacy = window.normalizePersonKey(empProfile.legacy_id);
                    if (keyLegacy && !rowMap.has(keyLegacy)) rowMap.set(keyLegacy, row);
                }
                // id del empleado
                if (empProfile.id) {
                    const keyEmpId = window.normalizePersonKey(empProfile.id);
                    if (keyEmpId && !rowMap.has(keyEmpId)) rowMap.set(keyEmpId, row);
                }
                // Todos los aliases del aliasMap que apunten a este empleado (ej. "Sandra" â†’ S. Sánchez)
                {
                    const _n = window.normalizeId || ((v) => String(v || '').trim().toLowerCase());
                    const _empNormId = _n(empProfile.id);
                    const _empNormInterno = _n(empProfile.id_interno);
                    aliasMap.forEach((canonicalId, aliasKey) => {
                        if (canonicalId === _empNormId || canonicalId === _empNormInterno) {
                            const keyAlias = window.normalizePersonKey(aliasKey);
                            if (keyAlias && keyAlias.length > 1 && !rowMap.has(keyAlias)) rowMap.set(keyAlias, row);
                        }
                    });
                }
            }
        });

        // Enrich rowMap: alias placeholder row for operationally named destinations
        const plazaRow = rowMap.get('¿?') || rowMap.get('') || null;
        if (plazaRow) {
            (events || []).forEach(ev => {
                if (window.normalizeEstado(ev.estado) === 'anulado') return;
                const destRaw = ev.empleado_destino_id || ev.destino || ev.companero || '';
                if (!destRaw) return;
                const destKey = window.normalizePersonKey(destRaw);
                if (destKey && destKey !== '¿?' && destKey !== '' && !rowMap.has(destKey)) {
                    rowMap.set(destKey, plazaRow);
                }
            });
        }

        const toSnapshotIdentity = (raw) => {
            if (!raw || String(raw).trim() === '') return null;
            const canonical = window.resolveEmployeeCanonicalId
                ? window.resolveEmployeeCanonicalId(raw, employees)
                : raw;
            const keyCanonical = window.normalizePersonKey(canonical || raw);
            if (keyCanonical && rowMap.has(keyCanonical)) return keyCanonical;
            return window.normalizePersonKey(raw) || null;
        };

        const rowMatchesEmployee = (row, rawId) => {
            const target = toSnapshotIdentity(rawId);
            const targetByName = window.normalizePersonKey(rawId);
            const rowId = toSnapshotIdentity(row.empleado_id || row.employee_id || row.id);
            if (target && rowId && rowId === target) return true;
            const rowName = window.normalizePersonKey(row.nombreVisible || row.nombre || '');
            if (rowName && targetByName && rowName === targetByName) return true;
            return false;
        };

        const findSnapshotRow = (rawId) => {
            const byKey = window.normalizePersonKey(rawId);
            if (byKey && rowMap.has(byKey)) return rowMap.get(byKey);
            return snap.rows.find(row => rowMatchesEmployee(row, rawId));
        };

        // 1. Validación de Ausencias
        events.forEach(ev => {
            if (window.normalizeEstado(ev.estado) === 'anulado') return;
            const evHotel = window.normalizeId(window.getEventoHotel
                ? window.getEventoHotel(ev)
                : (ev.hotel || ev.hotel_origen || ev.hotel_destino || (ev.payload && ev.payload.hotel_id) || ''));
            const snapHotelNorm = window.normalizeId(snapHotelId);
            if (evHotel && snapHotelNorm && evHotel !== snapHotelNorm) return;

            const tipoEv = window.normalizeTipo(ev.tipo);
            if (!['VAC', 'BAJA', 'PERM', 'PERMISO'].includes(tipoEv)) return;

            const evStart = window.normalizeDate
                ? window.normalizeDate(ev.fecha_inicio)
                : (ev.fecha_inicio || '');
            const evEnd = window.normalizeDate
                ? window.normalizeDate(ev.fecha_fin || ev.fecha_inicio)
                : (ev.fecha_fin || ev.fecha_inicio || '');
            if (!evStart || !wStart || evStart > wEnd || evEnd < wStart) return;

            const row = findSnapshotRow(ev.empleado_id);
            if (!row) {
                errors.push('[BLOQUEO] Evento ' + tipoEv + ' de ' + ev.empleado_id + ' no aparece en el snapshot de ' + snapHotelId);
                } else {
                const cellDates = Object.keys(row.cells).filter(d => d >= evStart && d <= evEnd && d >= wStart && d <= wEnd);
                cellDates.forEach(d => {
                    const cell = row.cells[d];
                    if (!cell) return;
                    const code = String(cell.code || '').toUpperCase();
                    const type = String(cell.type || '').toUpperCase();
                    const expectedCodes = { 'VAC': 'VAC', 'BAJA': 'BAJA', 'PERMISO': 'PERM', 'PERM': 'PERM' };
                    const expected = expectedCodes[tipoEv];
                    
                    const hasInterrupcion = events.some(e => 
                        window.normalizeTipo(e.tipo) === 'INTERRUPCION_VAC' &&
                        window.normalizeEstado(e.estado) !== 'anulado' &&
                        (window.eventoPerteneceAEmpleado ? window.eventoPerteneceAEmpleado(e, ev.empleado_id) : e.empleado_id === ev.empleado_id) &&
                        (window.eventoAplicaEnFecha ? window.eventoAplicaEnFecha(e, d) : (e.fecha_inicio <= d && (!e.fecha_fin || e.fecha_fin >= d)))
                    );

                    if (hasInterrupcion) return;

                    const hasHigherPriorityAbsence = events.some(e => {
                        const t = window.normalizeTipo(e.tipo);
                        const r = { 'BAJA': 1, 'IT': 1, 'PERMISO': 2, 'PERM': 2, 'VAC': 3 };
                        const currentRank = r[tipoEv] || 99;
                        const otherRank = r[t] || 99;
                        return otherRank < currentRank &&
                            window.normalizeEstado(e.estado) !== 'anulado' &&
                            (window.eventoPerteneceAEmpleado ? window.eventoPerteneceAEmpleado(e, ev.empleado_id) : e.empleado_id === ev.empleado_id) &&
                            (window.eventoAplicaEnFecha ? window.eventoAplicaEnFecha(e, d) : (e.fecha_inicio <= d && (!e.fecha_fin || e.fecha_fin >= d)));
                    });

                    if (hasHigherPriorityAbsence) return;

                    if (!(expected && (code === expected || code.startsWith(expected) || type === expected))) {
                        errors.push('[BLOQUEO] Evento ' + tipoEv + ' no renderizado para ' + row.nombreVisible + ' el ' + d);
                    }
                });
            }
        });

        // 2. Validación de Intercambios y Cambios de Turno
        events.forEach(ev => {
            // --- Helpers locales ---
            const _estadoNorm = window.normalizeEstado(ev.estado || '');
            const _isInactiveState = ['anulado','anulada','denegado','denegada',
                'rechazado','rechazada','inactivo','reemplazado'].includes(_estadoNorm);
            if (_isInactiveState) return; // Eventos inactivos nunca bloquean

            const normEv = window.normalizeCambioEvento(ev);
            if (!normEv || (normEv.tipo !== 'CAMBIO_TURNO' && normEv.tipo !== 'INTERCAMBIO_TURNO')) return;

            const evStart = normEv.fecha;
            if (!evStart || !wStart || evStart > wEnd || evStart < wStart) return;

            const evHotel = window.normalizeId(normEv.hotel || ev.hotel_origen || ev.hotel_destino || (ev.payload && ev.payload.hotel_id) || '');
            const snapHotelNorm = window.normalizeId(snapHotelId);
            if (evHotel && snapHotelNorm && evHotel !== snapHotelNorm) return;

            const idDest = toSnapshotIdentity(normEv.destino);

            // [SNAPSHOT_DESTINO_CHECK_TARGET]
            if (normEv.origen === 'Dani' || normEv.destino === 'Próximamente' || (ev.fecha_inicio && ev.fecha_inicio.startsWith('2026-10-21'))) {
                console.log('[SNAPSHOT_DESTINO_CHECK_TARGET]', {
                    eventoId: ev.id, fecha: evStart,
                    normalizadoOrigen: normEv.origen,
                    normalizadoDestino: normEv.destino,
                    idDest: idDest,
                    rowMapHasDest: idDest ? rowMap.has(idDest) : false
                });
            }

            // --- Determinar si es un intercambio bilateral o cambio unilateral ---
            const _tipoNorm = String(normEv.tipo || '').toUpperCase();
            const _esIntercambio = _tipoNorm === 'INTERCAMBIO_TURNO'
                || normEv.esIntercambio === true
                || (ev.tipo && String(ev.tipo).toUpperCase().includes('INTERCAMBIO'));

            // Placeholder destinations are valid operational destinations
            const isPlaceholderDest = ['¿?', '?', 'proximamente'].includes(
                window.normalizePersonKey(normEv.destino)
            );
            const destinoEsVacio = !normEv.destino
                || String(normEv.destino).trim() === ''
                || String(normEv.destino).toUpperCase() === 'NULL'
                || String(normEv.destino).toUpperCase() === 'UNDEFINED';

            // REGLA PROTEGIDA: Intercambio activo con destino vacío â†’ BLOQUEO
            // Cambio unilateral sin destino â†’ AVISO (no bloqueo)
            if (destinoEsVacio && !isPlaceholderDest) {
                if (_esIntercambio) {
                    errors.push('[BLOQUEO] Intercambio de ' + normEv.origen + ' el ' + evStart + ' tiene destino desconocido o vacío. Debe resolverse antes de publicar.');
                } else {
                    warnings.push('[AVISO] Cambio unilateral de ' + normEv.origen + ' el ' + evStart + ' sin compañero asignado.');
                }
                return;
            }

            const findOperationalRow = (rawId, date) => {
                const directKey = window.normalizePersonKey(rawId);
                if (directKey && rowMap.has(directKey)) return rowMap.get(directKey);
                const target = toSnapshotIdentity(rawId);
                if (target && target !== directKey && rowMap.has(target)) return rowMap.get(target);

                // Extra: si rawId es un id_interno (EMP-XXXX) o UUID, buscar el perfil cuyo
                // id_interno / id / nombre coincida, y re-intentar con sus otras claves.
                if (employees && employees.length) {
                    const norm = window.normalizeId || ((v) => String(v || '').trim().toLowerCase());
                    const rawNorm = norm(rawId);
                    const matchedProfile = employees.find(emp =>
                        norm(emp.id_interno) === rawNorm ||
                        norm(emp.id)         === rawNorm ||
                        norm(emp.nombre)     === rawNorm ||
                        norm(emp.legacy_id)  === rawNorm ||
                        norm(emp.uuid)       === rawNorm
                    );
                    if (matchedProfile) {
                        // Intentar todas las claves del perfil encontrado contra el rowMap
                        const altKeys = [matchedProfile.id, matchedProfile.nombre,
                            matchedProfile.id_interno, matchedProfile.legacy_id, matchedProfile.uuid]
                            .filter(Boolean)
                            .map(window.normalizePersonKey || ((v) => String(v).toLowerCase().trim()))
                            .filter(Boolean);
                        for (const altKey of altKeys) {
                            if (rowMap.has(altKey)) return rowMap.get(altKey);
                        }
                        // También buscar en snap.rows directamente
                        const found = snap.rows.find(row => {
                            const rowIdNorm = norm(row.empleado_id || row.employee_id || '');
                            const rowNameNorm = norm(row.nombreVisible || row.nombre || '');
                            return rowIdNorm === norm(matchedProfile.id) ||
                                   rowIdNorm === norm(matchedProfile.id_interno) ||
                                   rowNameNorm === norm(matchedProfile.nombre);
                        });
                        if (found) return found;
                    }
                }

                // Fallback B: Coincidencia en snap.rows por primer carácter/inicial (ej. "Sandra" <-> "S. Sánchez")
                if (directKey && directKey.length > 1) {
                    const initialChar = directKey[0];
                    const foundRow = snap.rows.find(row => {
                        const rNameNorm = (window.normalizePersonKey || ((v) => String(v).toLowerCase().trim()))(row.nombreVisible || row.nombre || row.empleado || '');
                        if (!rNameNorm) return false;
                        return rNameNorm.startsWith(initialChar) && (
                            directKey.includes(rNameNorm) || rNameNorm.includes(directKey) ||
                            (rNameNorm.match(/^([a-z])[\s.]+(.+)$/i) && rNameNorm[0] === initialChar)
                        );
                    });
                    if (foundRow) return foundRow;
                }

                // Fallback: look for ¿? row if the key is unknown
                if (directKey && directKey !== '¿?' && !rowMap.has(directKey)) {
                    const plazaRowFound = rowMap.get('¿?')
                        || snap.rows.find(r => r.empleado_id === '¿?' || r.nombreVisible === '¿?');
                    if (plazaRowFound) return plazaRowFound;
                }
                return snap.rows.find(row => {
                    if (rowMatchesEmployee(row, rawId)) return true;
                    const cell = row.cells[date];
                    if (cell && cell.sustituyeA) {
                        const sk = window.normalizePersonKey(cell.sustituyeA);
                        if (sk && (sk === directKey || sk === target)) return true;
                    }
                    return false;
                });
            };

            // Helper: check all valid marker fields — 🔄 lives in icons[], not cell.code
            const hasCambioMarker = (cell) => {
                if (!cell) return false;
                const iconsArr = Array.isArray(cell.icons) ? cell.icons : [];
                if (iconsArr.some(ic => String(ic).includes('\u{1F504}') || String(ic).includes('🔄') || String(ic).includes('\u21BA'))) return true;
                if (cell.changed || cell.isModified) return true;
                if (String(cell.code || '').includes('🔄') || String(cell.label || '').includes('🔄')) return true;
                if (cell._finalState && (cell._finalState.sourceReason || '').toUpperCase().includes('CAMBIO')) return true;
                if ((cell.origen || '').toUpperCase().includes('INTERCAMBIO') || (cell.origen || '').toUpperCase().includes('CAMBIO')) return true;
                return false;
            };

            const rowOrig = findOperationalRow(normEv.origen, evStart);
            const rowDest = findOperationalRow(normEv.destino, evStart);

            if (!rowOrig) {
                const labelOrig = (window.getEmployeeLabel ? window.getEmployeeLabel(normEv.origen) : null) || normEv.origen;
                errors.push('[BLOQUEO] Origen de intercambio ' + labelOrig + ' no aparece en el snapshot');
            } else {
                const cell = rowOrig.cells[evStart];
                const hasMarker = hasCambioMarker(cell);
                console.log('[OCT_SNAPSHOT_BUILD_FINAL] origen=' + normEv.origen + ' fecha=' + evStart, {
                    turno: cell ? cell.code : 'NO CELL',
                    icons: cell ? cell.icons : [],
                    changed: cell ? cell.changed : false,
                    hasMarker
                });
                if (cell && !hasMarker) {
                    // Only warn — not block — when marker is truly absent
                    warnings.push('[AVISO] Intercambio sin marker para ' + rowOrig.nombreVisible + ' el ' + evStart + ' (icons=' + JSON.stringify(cell.icons) + ')');
                }
            }

            if (!rowDest) {
                const labelDest = (window.getEmployeeLabel ? window.getEmployeeLabel(normEv.destino) : null) || normEv.destino;
                errors.push('[BLOQUEO] Destino de intercambio ' + labelDest + ' no aparece en el snapshot');
            } else {
                const cell = rowDest.cells[evStart];
                const hasMarker = hasCambioMarker(cell);
                console.log('[OCT_SNAPSHOT_BUILD_FINAL] destino=' + normEv.destino + ' fecha=' + evStart, {
                    turno: cell ? cell.code : 'NO CELL',
                    icons: cell ? cell.icons : [],
                    changed: cell ? cell.changed : false,
                    hasMarker
                });
                if (cell && !hasMarker) {
                    warnings.push('[AVISO] Intercambio sin marker para ' + rowDest.nombreVisible + ' el ' + evStart + ' (icons=' + JSON.stringify(cell.icons) + ')');
                }
            }
        });
    }

    // Cross-hotel duplicate check
    const allEmps = {};
    snapshots.forEach(s => s.rows.forEach(r => {
        const id = r.empleado_id || r.nombreVisible;
        if (!allEmps[id]) allEmps[id] = [];
        Object.entries(r.cells).forEach(([fecha, c]) => {
            if (c.code && c.code !== '—' && c.code !== '') {
                allEmps[id].push({ fecha, hotel: s.hotel_nombre });
            }
        });
    }));
    Object.entries(allEmps).forEach(([id, shifts]) => {
        const days = {};
        shifts.forEach(s => {
            if (!days[s.fecha]) days[s.fecha] = [];
            days[s.fecha].push(s);
        });
        Object.entries(days).forEach(([fecha, entries]) => {
            if (entries.length > 1) {
                const hotels = entries.map(e => e.hotel).join(' y ');
                errors.push('[BLOQUEO] Duplicado operativo: ' + id + ' tiene turnos en ' + hotels + ' el ' + fecha);
            }
        });
    });

    return { ok: errors.length === 0, errors, warnings };
};

// [REMOVED] Duplicate window.publishToSupabase was here.
// The real implementation is at the function defined above (showPublishPreview flow).
// This duplicate had a TDZ bug on `weeksAffected` and was overriding the correct function.

window.revertirPublicacion = async (logId) => {
    if (!confirm('¿Estás seguro de revertir esta publicación? Se restaurarán los turnos anteriores registrados en el log.')) return;

    try {
        window.addLog(`Iniciando reversión de publicación ${logId}...`, 'warn');
        const log = await window.TurnosDB.getLog(logId);
        
        if (!log || !log.cambios_detalle_json || log.revertida) {
            throw new Error('El log no es válido o ya ha sido revertido.');
        }

        const revertData = log.cambios_detalle_json.map(d => ({
            empleado_id: d.empleado_id,
            fecha: d.fecha,
            turno: d.anterior,
            tipo: 'NORMAL',
            hotel_id: d.hotel,
            updated_by: `ROLLBACK_${logId.slice(0,8)}`
        }));

        await window.TurnosDB.bulkUpsert(revertData);
        await window.TurnosDB.updateLog(logId, { revertida: true, estado: 'revertido' });
        if (window.invalidatePreviewSnapshotCache) window.invalidatePreviewSnapshotCache('rollback');

        window.addLog(`Reversión completada: ${revertData.length} turnos restaurados.`, 'ok');
        alert('Publicación revertida con éxito.');
        
        window.renderDashboard();
        window.renderPreview();
    } catch (err) {
        console.error('Error al revertir:', err);
        alert('Error al revertir: ' + err.message);
    }
};

// ==========================================
// 13. REAL-TIME OPERATIONAL DASHBOARD (V2 - ACTIVE CONTROL)
// ==========================================

// â”€â”€â”€ getGlobalPendingPublicationStatus â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Queries Supabase directly for ALL hotels/weeks with active events newer
// than their published snapshot. Independent of any UI state / _previewDate.

window.getCurrentYearPendingAssignments = async function(year = new Date().getFullYear(), endDateISO = null) {
    const result = { year, count: 0, items: [], byHotel: new Map(), startDate: null, endDate: null };
    try {
        if (!window.TurnosDB?.fetchTurnosBase) return result;
        const todayISO = window.isoDate ? window.isoDate(new Date()) : new Date().toISOString().slice(0, 10);
        const start = endDateISO
            ? todayISO
            : (todayISO.slice(0, 4) === String(year) ? todayISO : `${year}-01-01`);
        const end = endDateISO ? String(endDateISO).slice(0, 10) : `${year}-12-31`;
        result.startDate = start;
        result.endDate = end;
        if (end < start) return result;
        const rows = await window.TurnosDB.fetchTurnosBase(start, end, null);
        let employees = window.empleadosGlobales || [];
        if ((!employees || employees.length === 0) && window.TurnosDB?.getEmpleados) {
            employees = await window.TurnosDB.getEmpleados();
            window.empleadosGlobales = employees;
        }
        const normalize = window.normalizeId || ((raw) => String(raw || '').trim().toLowerCase());
        const findProfile = (empId) => employees.find(e => normalize(e.id) === normalize(empId) || normalize(e.nombre) === normalize(empId));
        const isPlaceholderEmployee = (empId) => /^_DUP|^Test_|^test_|\?/.test(String(empId || ''));
        const hasValidId = (empId) => {
            const profile = findProfile(empId);
            if (!profile) return !isPlaceholderEmployee(empId);
            return /^EMP-\d{4,}$/.test(String(profile.id_interno || profile.id || empId).trim());
        };
        const isSupport = (empId) => {
            const profile = findProfile(empId);
            return Boolean(profile && window.isEmpleadoOcasionalOApoyo && window.isEmpleadoOcasionalOApoyo(profile));
        };
        const isPendingTurno = (value) => {
            const raw = String(value || '').trim();
            const meta = window.employeeProfileShiftCodeMeta ? window.employeeProfileShiftCodeMeta(raw) : { code: raw.toUpperCase() };
            return !raw || raw === '-' || raw === '\u2014' || /PENDIENTE/i.test(raw) || meta.code === '-' || meta.code === '\u2014';
        };

        (rows || []).forEach(row => {
            const empId = row.empleado_id || row.empleadoId || '';
            if (!empId || isPlaceholderEmployee(empId)) return;
            if (!hasValidId(empId) || isSupport(empId)) return;
            if (!isPendingTurno(row.turno)) return;

            const profile = findProfile(empId);
            const hotel = row.hotel_id || row.hotel || profile?.hotel || 'Sin hotel';
            const item = {
                fecha: String(row.fecha || '').slice(0, 10),
                hotel,
                empleado: profile?.nombre || empId,
                empleadoId: profile?.id_interno || empId
            };
            result.items.push(item);
            result.byHotel.set(hotel, (result.byHotel.get(hotel) || 0) + 1);
        });
        result.items.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.empleado).localeCompare(String(b.empleado)));
        result.count = result.items.length;
    } catch (err) {
        console.warn('[PENDING_ASSIGNMENTS_YEAR]', err);
    }
    return result;
};

window.getGlobalPendingPublicationStatus = async function() {
    const result = {
        totalPendingChanges: 0,
        totalOutdatedSnapshots: 0,
        pendingEvents: [],
        outdatedSnapshots: [],
        byHotelWeek: [],
        globalPublishedUntil: null,
        lastChangeAt: null
    };
    // Fecha/hora del cambio mas reciente pendiente de publicar (para el aviso del panel)
    const latestOf = (items, fields) => {
        let max = null;
        (items || []).forEach(it => {
            for (const f of fields) {
                const v = it && it[f];
                if (!v) continue;
                const t = new Date(v).getTime();
                if (!isNaN(t) && (max === null || t > max)) max = t;
                break;
            }
        });
        return max === null ? null : new Date(max).toISOString();
    };
    const trackLast = (iso) => {
        if (iso && (!result.lastChangeAt || iso > result.lastChangeAt)) result.lastChangeAt = iso;
        return iso;
    };
    try {
        const today = window.isoDate ? window.isoDate(new Date()) : new Date().toISOString().split('T')[0];
        // Rango amplio: debe cubrir publicaciones operativas de largo plazo.
        // Un año exacto desde hoy corta semanas futuras ya publicadas (ej. enero 2028).
        const rangeStart = window.addIsoDays ? window.addIsoDays(today, -90) : today;
        const rangeEnd   = window.addIsoDays ? window.addIsoDays(today, 730) : today;

        const normHotel = (h) => {
            if (window.TurnosRules && window.TurnosRules.normalizeHotelName) {
                return window.TurnosRules.normalizeHotelName(h);
            }
            const raw = String(h || '').trim().toLowerCase();
            if (raw === 'cumbria' || raw === 'cumbria spahotel' || raw === 'cumbria spa&hotel') return 'Cumbria Spa&Hotel';
            if (raw === 'guadiana' || raw === 'sercotel' || raw === 'sercotel guadiana') return 'Sercotel Guadiana';
            return h || 'UNKNOWN';
        };

        // 1. Fetch all active events in the broad range
        const ACTIVE_STATES = ['activo','activa','aprobado','aprobada','pendiente'];
        const evtsAll = await window.TurnosDB.fetchEventos(rangeStart, rangeEnd);
        const activeEvts = (evtsAll || []).filter(e => {
            if (!ACTIVE_STATES.includes((e.estado||'').toLowerCase())) return false;
            const evtDate = e.fecha_inicio || e.fecha || today;
            return evtDate >= rangeStart && evtDate <= rangeEnd;
        });

        // 2. Fetch all active snapshots in the same range
        let snapshotsAll = [];
        try {
            if (window.TurnosDB && window.TurnosDB.client) {
                const snapRes = await window.TurnosDB.client
                    .from('publicaciones_cuadrante')
                    .select('id,hotel,semana_inicio,semana_fin,created_at,version,estado,snapshot_json')
                    .eq('estado', 'activo')
                    .gte('semana_fin', rangeStart)
                    .lte('semana_inicio', rangeEnd)
                    .order('version', { ascending: false });
                snapshotsAll = snapRes.data || [];
            }
        } catch(se) { console.warn('[GLOBAL_STATUS] snapshot fetch error:', se.message); }

        // Helper para validar que el contenido del snapshot corresponda realmente a la semana
        const isSnapshotContentValid = (s) => {
            if (!s) return false;
            if (s.semana_inicio) {
                const dt = new Date(s.semana_inicio + 'T12:00:00');
                if (dt.getDay() !== 1) return false; // Solo cuadrantes que empiezan en Lunes
            }
            if (!s.snapshot_json) return true; // fallback por si no tiene json completo
            const rows = s.snapshot_json.rows || s.snapshot_json.cuadrante || [];
            if (!Array.isArray(rows) || rows.length === 0) return false;
            const weekStart = s.semana_inicio;
            const weekEnd = s.semana_fin || (window.addIsoDays ? window.addIsoDays(weekStart, 6) : weekStart);
            return rows.some(r => {
                const dias = r.dias || {};
                const keys = Object.keys(dias);
                return keys.some(k => k >= weekStart && k <= weekEnd);
            });
        };

        // Build map: canonicalHotel::semanaInicio â†’ latest valid snapshot
        const snapMap = new Map();
        snapshotsAll.forEach(s => {
            if (!isSnapshotContentValid(s)) {
                console.warn('[GLOBAL_STATUS] Ignorando snapshot con fechas invalidas/corruptas:', s.id, s.hotel, s.semana_inicio);
                return;
            }

            const h = normHotel(s.hotel);
            const key = h + '::' + s.semana_inicio;
            if (!snapMap.has(key)) snapMap.set(key, s); // already sorted desc
        });

        // Helper: get Monday for a date
        const getMonday = (dateStr) => {
            if (window.getMonday) {
                const d = new Date(dateStr + 'T12:00:00');
                return window.isoDate(window.getMonday(d));
            }
            const d = new Date(dateStr + 'T12:00:00');
            const day = d.getDay();
            const diff = (day === 0 ? -6 : 1 - day);
            d.setDate(d.getDate() + diff);
            return d.toISOString().split('T')[0];
        };

        const currentWeekStart = getMonday(today);
        const addDays = window.addIsoDays || ((dateStr, days) => {
            const d = new Date(`${dateStr}T12:00:00`);
            d.setDate(d.getDate() + days);
            return d.toISOString().split('T')[0];
        });

        // Calcular cobertura continua publicada desde la semana actual.
        // No usar la fecha maxima: una semana futura aislada no significa que todo hasta ahi este publicado.
        const activeHotels = ['Cumbria Spa&Hotel', 'Sercotel Guadiana'];
        const hotelContinuousUntil = activeHotels.map(hotel => {
            let weekStart = currentWeekStart;
            let lastCoveredEnd = null;
            while (weekStart <= rangeEnd) {
                const snap = snapMap.get(normHotel(hotel) + '::' + weekStart);
                if (!snap) break;
                lastCoveredEnd = snap.semana_fin || addDays(weekStart, 6);
                weekStart = addDays(weekStart, 7);
            }
            return lastCoveredEnd;
        });
        result.globalPublishedUntil = hotelContinuousUntil.every(Boolean)
            ? hotelContinuousUntil.reduce((min, date) => date < min ? date : min, hotelContinuousUntil[0])
            : null;

        // 3. Group events by canonicalHotel+week and check against snapshot
        const grouped = new Map();
        activeEvts.forEach(e => {
            const evtDate = e.fecha_inicio || e.fecha || today;
            const hotel = normHotel(e.hotel_origen || e.hotel_id || e.hotel);
            const weekStart = getMonday(evtDate);
            const key = hotel + '::' + weekStart;
            if (!grouped.has(key)) grouped.set(key, { hotel, weekStart, events: [] });
            grouped.get(key).events.push(e);
        });

        for (const [key, group] of grouped) {
            const snap = snapMap.get(key);
            if (!snap) {
                // No snapshot at all for this hotel+week
                result.totalPendingChanges += 1;
                result.pendingEvents.push(...group.events);
                result.byHotelWeek.push({
                    hotel: group.hotel, weekStart: group.weekStart,
                    snapshotExists: false, pendingCount: group.events.length,
                    isOutdated: false, eventIds: group.events.map(e => e.id),
                    lastChangeAt: trackLast(latestOf(group.events, ['updated_at', 'created_at']))
                });
                continue;
            }
            const snapDate = new Date(snap.created_at);
            const newerEvts = group.events.filter(e => {
                const d = e.updated_at || e.created_at;
                // Tolerancia de 5 segundos para evitar desfases de reloj o tiempos de ejecución de red
                return d && (new Date(d).getTime() - snapDate.getTime() > 5000);
            });

            if (newerEvts.length > 0) {
                // Verificar si existe alguna diferencia real entre el snapshot publicado y la versión actual
                let hasRealDiff = true;
                if (snap && snap.snapshot_json && window.PublicationSnapshot?.diffPublishedSchedules) {
                    try {
                        const employees = (window.empleadosGlobales && window.empleadosGlobales.length)
                            ? window.empleadosGlobales
                            : await window.TurnosDB.getEmpleados();
                        const { baseIndex } = window.buildIndices ? window.buildIndices(employees) : { baseIndex: { aliasesEmpleado: new Map() } };
                        const uCtx = window.ShiftResolver.createIdentityContext({ baseIndex, employees });
                        const context = { resolveEmployeeId: (id) => window.ShiftResolver.getCanonicalEmployeeId(id, uCtx) };
                        const currentSnap = (await window.buildPublicationSnapshotPreview(group.weekStart, group.hotel))?.[0];
                        if (currentSnap) {
                            const diffs = window.PublicationSnapshot.diffPublishedSchedules(currentSnap, snap.snapshot_json, context);
                            hasRealDiff = diffs.length > 0;
                        }
                    } catch (_diffErr) {
                        hasRealDiff = true;
                    }
                }

                if (hasRealDiff) {
                    const _evLast = trackLast(latestOf(newerEvts, ['updated_at', 'created_at']));
                    result.totalPendingChanges += 1;
                    result.totalOutdatedSnapshots++;
                    result.pendingEvents.push(...newerEvts);
                    result.outdatedSnapshots.push({
                        hotel: group.hotel, weekStart: group.weekStart,
                        snapshotId: snap.id, snapshotDate: snap.created_at,
                        pendingCount: newerEvts.length,
                        eventIds: newerEvts.map(e => e.id),
                        lastChangeAt: _evLast
                    });
                    result.byHotelWeek.push({
                        hotel: group.hotel, weekStart: group.weekStart,
                        snapshotExists: true, snapshotDate: snap.created_at,
                        pendingCount: newerEvts.length, isOutdated: true,
                        eventIds: newerEvts.map(e => e.id),
                        lastChangeAt: _evLast
                    });
                }
            }
        }

        // SEGUNDA PASADA: detectar semanas en la tabla 'turnos' sin snapshot publicado (semana actual o futuras)
        try {
            const turnosRes = await window.TurnosDB.client
                .from('turnos')
                .select('hotel_id, fecha, updated_at')
                .gte('fecha', rangeStart)
                .lte('fecha', rangeEnd);
            const turnosData = turnosRes.data || [];

            // Agrupar turnos por canonicalHotel+semana
            const turnosGrouped = new Map();
            turnosData.forEach(t => {
                const weekStart = getMonday(t.fecha);
                // Solo evaluar la semana actual o futuras
                if (weekStart < currentWeekStart) return;

                const hotel = normHotel(t.hotel_id);
                const key = hotel + '::' + weekStart;
                if (!turnosGrouped.has(key)) turnosGrouped.set(key, { hotel, weekStart, count: 0, turnos: [] });
                turnosGrouped.get(key).count++;
                turnosGrouped.get(key).turnos.push(t);
            });

            for (const [key, group] of turnosGrouped) {
                const snap = snapMap.get(key);
                if (!snap) {
                    if (grouped.has(key)) continue;
                    result.totalPendingChanges += 1;
                    result.byHotelWeek.push({
                        hotel: group.hotel, weekStart: group.weekStart,
                        snapshotExists: false, pendingCount: group.count,
                        isOutdated: false, source: 'turnos_sin_snapshot',
                        lastChangeAt: trackLast(latestOf(group.turnos, ['updated_at']))
                    });
                } else if (!grouped.has(key)) {
                    const snapDate = new Date(snap.created_at);
                    const newerTurnos = (group.turnos || []).filter(t => {
                        const d = t.updated_at;
                        return d && (new Date(d).getTime() - snapDate.getTime() > 5000);
                    });
                    if (newerTurnos.length > 0) {
                        const _tLast = trackLast(latestOf(newerTurnos, ['updated_at']));
                        result.totalPendingChanges += 1;
                        result.totalOutdatedSnapshots++;
                        result.outdatedSnapshots.push({
                            hotel: group.hotel, weekStart: group.weekStart,
                            snapshotId: snap.id, snapshotDate: snap.created_at,
                            pendingCount: newerTurnos.length,
                            source: 'turnos_actualizados',
                            lastChangeAt: _tLast
                        });
                        result.byHotelWeek.push({
                            hotel: group.hotel, weekStart: group.weekStart,
                            snapshotExists: true, snapshotDate: snap.created_at,
                            pendingCount: newerTurnos.length, isOutdated: true,
                            source: 'turnos_actualizados',
                            lastChangeAt: _tLast
                        });
                    }
                }
            }
        } catch (turnosErr) {
            console.warn('[GLOBAL_STATUS] No se pudo revisar turnos sin snapshot:', turnosErr.message);
        }

        console.log('[GLOBAL_PENDING_PUBLICATION_STATUS]', {
            totalPendingChanges: result.totalPendingChanges,
            totalOutdatedSnapshots: result.totalOutdatedSnapshots,
            pendingEventsCount: result.pendingEvents.length,
            globalPublishedUntil: result.globalPublishedUntil,
            outdatedSnapshots: result.outdatedSnapshots.map(os => ({
                hotel: os.hotel,
                weekStart: os.weekStart,
                eventCount: os.pendingCount,
                eventIds: os.eventIds,
                snapshotPublishedAt: os.snapshotDate
            }))
        });
    } catch(err) {
        console.error('[GLOBAL_STATUS] Error:', err.message);
    }
    return result;
};

// â”€â”€â”€ Global Error Capture â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
window.__APP_ERRORS__ = window.__APP_ERRORS__ || [];
window.addEventListener('error', (evt) => {
    window.__APP_ERRORS__.push({ ts: Date.now(), type: 'error', msg: evt.message, file: evt.filename, line: evt.lineno });
    if (window.__APP_ERRORS__.length > 50) window.__APP_ERRORS__.shift();
});
window.addEventListener('unhandledrejection', (evt) => {
    const msg = evt.reason?.message || String(evt.reason || 'Unknown rejection');
    window.__APP_ERRORS__.push({ ts: Date.now(), type: 'rejection', msg });
    if (window.__APP_ERRORS__.length > 50) window.__APP_ERRORS__.shift();
});

// â”€â”€â”€ Visual Rules Health Check â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
window.checkVisualRulesHealth = function() {
    const results = { ok: true, issues: [] };
    if (!window.TurnosRules) {
        results.ok = false;
        results.issues.push('TurnosRules no cargado');
        return results;
    }
    const TR = window.TurnosRules;
    const tests = [
        { input: { code: 'BAJA', type: 'BAJA' }, expect: /Baja.*\u{1FA7A}/u, name: 'Baja 🩸' },
        { input: { code: 'PERM', type: 'PERM' }, expect: /Permiso.*\u{1F5D3}/u, name: 'Permiso 🗓️' },
        { input: { code: 'N', type: 'NORMAL' }, expect: /Noche/i, name: 'Noche label' },
        { input: { code: 'D', type: 'NORMAL' }, expect: /Descanso/i, name: 'Descanso label' },
        { input: { code: 'VAC', type: 'VAC' }, expect: /Vacaciones/i, name: 'Vacaciones label' },
    ];
    tests.forEach(t => {
        try {
            const d = TR.getPublicCellDisplay(t.input, { compact: false });
            if (!t.expect.test(d.text || d.label || '')) {
                results.ok = false;
                results.issues.push('Regla visual rota: ' + t.name + ' => got "' + (d.label || '') + '"');
            }
        } catch(e) {
            results.ok = false;
            results.issues.push('Error en test ' + t.name + ': ' + e.message);
        }
    });
    // Descanso class check
    try {
        const dk = TR.shiftKey('D', 'NORMAL');
        if (dk !== 'd') {
            results.ok = false;
            results.issues.push('Descanso shiftKey devuelve "' + dk + '" en vez de "d"');
        }
    } catch(e) {}
    console.log('[VISUAL_RULES_HEALTH]', results);
    return results;
};

// â”€â”€â”€ validateSystemHealth â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
window.validateSystemHealth = async function(weekStart, weekEnd) {
    const health = {
        ok: true,
        criticals: [],
        warnings: [],
        info: [],
        pendingChanges: 0,
        auditContext: { weekStart, weekEnd, source: 'dashboard', ts: new Date().toISOString() }
    };
    try {
        // 1. Pending changes
        if (window.hasPendingPublicationChanges) {
            const hotels = ['Sercotel Guadiana', 'Cumbria Spa&Hotel'];
            const pend = await window.hasPendingPublicationChanges({ weekStart, weekEnd, hotels });
            health.pendingChanges = pend.count;
            if (pend.count > 0) {
                health.ok = false;
                health.warnings.push(pend.count + ' cambio(s) pendiente(s) de publicar');
            }
            health.auditContext.pendingDetails = pend.details;
        }

        // 2. JS errors
        const recentErrors = (window.__APP_ERRORS__ || []).filter(e => Date.now() - e.ts < 300000);
        if (recentErrors.length > 0) {
            health.ok = false;
            const criticalPatterns = ['is not a function', 'ReferenceError', 'SyntaxError', 'Cannot access', 'fecha=lte.' + 'null'];
            recentErrors.forEach(err => {
                const isCritical = criticalPatterns.some(p => (err.msg || '').includes(p));
                if (isCritical) {
                    health.criticals.push('Error JS: ' + (err.msg || '').substring(0, 80));
                } else {
                    health.warnings.push('Error JS: ' + (err.msg || '').substring(0, 80));
                }
            });
        }

        // 3. Visual rules
        const vr = window.checkVisualRulesHealth();
        if (!vr.ok) {
            health.ok = false;
            vr.issues.forEach(issue => health.criticals.push(issue));
        }

        // 4. Required functions
        const requiredFns = ['cloneExcelRows', 'publishToSupabase', 'validatePublicationSnapshot',
            'buildPublicationSnapshotPreview', 'showPublishPreview'];
        requiredFns.forEach(fn => {
            if (typeof window[fn] !== 'function') {
                health.ok = false;
                health.criticals.push('Funcion obligatoria inexistente: ' + fn);
            }
        });

        // 5. TurnosRules loaded
        if (!window.TurnosRules) {
            health.ok = false;
            health.criticals.push('TurnosRules no cargado');
        }

        // 6. Supabase connection
        if (!window.TurnosDB) {
            health.ok = false;
            health.criticals.push('TurnosDB no inicializado');
        }

        // 7. Stale snapshot check — detect when published snapshot predates active events
        try {
            if (window.TurnosDB && window.TurnosDB.client) {
                const hotelsToAudit = ['Sercotel Guadiana', 'Cumbria Spa&Hotel'];
                for (const hotel of hotelsToAudit) {
                    const snapRes = await window.TurnosDB.client
                        .from('publicaciones_cuadrante')
                        .select('id,hotel,semana_inicio,created_at,version,estado')
                        .eq('estado', 'activo')
                        .eq('hotel', hotel)
                        .eq('semana_inicio', weekStart)
                        .order('version', { ascending: false })
                        .limit(1);
                    const lastSnap = snapRes.data?.[0];
                    if (lastSnap) {
                        const lastPubDate = new Date(lastSnap.created_at);
                        // Check for active events AFTER this snapshot
                        const evtsRes = await window.TurnosDB.fetchEventos(weekStart, weekEnd);
                        const ACTIVE = ['activo','activa','aprobado','aprobada','pendiente'];
                        const newerActive = (evtsRes || []).filter(e => {
                            if (!ACTIVE.includes((e.estado||'').toLowerCase())) return false;
                            const d = e.updated_at || e.created_at;
                            return d && new Date(d) > lastPubDate;
                        });
                        if (newerActive.length > 0) {
                            health.ok = false;
                            health.criticals.push(
                                `Snapshot desactualizado: ${hotel} semana ${weekStart} — ` +
                                `publicado ${lastPubDate.toLocaleDateString()} pero hay ${newerActive.length} evento(s) activo(s) posteriores. ` +
                                `Debe republicarse.`
                            );
                            console.log('[PANEL_SYNC_HEALTH_OCT_TARGET]', {
                                weekStart, hotel,
                                snapshotId: lastSnap.id,
                                snapshotDate: lastSnap.created_at,
                                activeEventsAfterSnapshot: newerActive.length,
                                indexMatchesSnapshot: false,
                                mobileMatchesSnapshot: false,
                                panelShouldBeStable: false,
                                criticalIfMismatch: true
                            });
                        }
                    }
                }
            }
        } catch (snapCheckErr) {
            health.warnings.push('No se pudo verificar estado de snapshot: ' + snapCheckErr.message);
        }

        console.log('[HEALTH_CONTEXT]', health.auditContext);
    } catch (err) {
        health.ok = false;
        health.criticals.push('Error en validateSystemHealth: ' + err.message);
    }
    return health;
};

window.getDailyShiftCoverageRisks = async function(startISO = null, endISO = null) {
    const risks = [];
    try {
        if (!window.buildPublicationSnapshotPreview || !window.TurnosDB) return risks;
        const today = window.isoDate ? window.isoDate(new Date()) : new Date().toISOString().slice(0, 10);
        const start = String(startISO || today).slice(0, 10);
        const end = String(endISO || (window.addIsoDays ? window.addIsoDays(today, 60) : today)).slice(0, 10);
        if (!start || !end || end < start) return risks;

        const getMondayISO = (dateStr) => {
            if (window.getMonday && window.isoDate) {
                return window.isoDate(window.getMonday(new Date(`${dateStr}T12:00:00`)));
            }
            const d = new Date(`${dateStr}T12:00:00`);
            const day = d.getDay();
            d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
            return d.toISOString().slice(0, 10);
        };
        const addDays = window.addIsoDays || ((dateStr, days) => {
            const d = new Date(`${dateStr}T12:00:00`);
            d.setDate(d.getDate() + days);
            return d.toISOString().slice(0, 10);
        });
        const format = window.fmtDateLegacy || window.formatDateES || ((dateStr) => dateStr);
        const shiftName = { M: 'mañana', T: 'tarde', N: 'noche', D: 'descanso' };
        const employees = window.empleadosGlobales || [];
        const normalize = window.normalizeId || ((raw) => String(raw || '').trim().toLowerCase());
        const findProfile = (empId) => employees.find(e => normalize(e.id) === normalize(empId) || normalize(e.nombre) === normalize(empId) || normalize(e.id_interno) === normalize(empId));
        const isCoverageSupportProfile = (emp) => {
            const name = normalize(emp?.nombre || emp?.nombreVisible || emp?.name || emp?.empleado || '');
            const id = normalize(emp?.id || emp?.empleado_id || emp?.employee_id || '');
            const internalId = normalize(emp?.id_interno || '');
            if (name === 'natalio' || id === 'natalio' || id === 'emp-0006' || internalId === 'emp-0006') return false;
            const type = normalize(emp?.tipoPersonal || emp?.tipo_personal || emp?.tipo || '');
            return type === 'apoyo' || type === 'ocasional';
        };
        const isSupportRow = (row) => {
            if (isCoverageSupportProfile(row)) return true;
            const empId = row?.empleado_id || row?.empleadoId || row?.employee_id || row?.employeeId || row?.id || row?.nombre || row?.name;
            const profile = findProfile(empId);
            return Boolean(profile && isCoverageSupportProfile(profile));
        };
        const codeOf = (cell) => {
            if (!cell) return '';
            if (cell.isAbsence || /VAC|BAJA|IT|PERM|FORM/i.test(String(cell.type || ''))) return '';
            const raw = cell.code || cell.turno || cell.label || '';
            const fixedRaw = window.fixMojibake ? window.fixMojibake(raw) : raw;
            if (String(fixedRaw || '').trim() === '-' || String(fixedRaw || '').trim() === '\u2014') return 'D';
            const meta = window.employeeProfileShiftCodeMeta
                ? window.employeeProfileShiftCodeMeta(raw)
                : { code: String(raw || '').trim().toUpperCase() };
            return meta.code || '';
        };

        let week = getMondayISO(start);
        const endWeek = getMondayISO(end);
        while (week <= endWeek) {
            const snapshots = await window.buildPublicationSnapshotPreview(week, 'all');
            (snapshots || []).forEach(snap => {
                const hotel = snap.hotel_nombre || snap.hotel_id || snap.hotel || 'Sin hotel';
                for (let i = 0; i < 7; i++) {
                    const date = addDays(week, i);
                    if (date < start || date > end) continue;
                    const counts = { M: 0, T: 0, N: 0, D: 0, supportWorking: 0 };
                    let hasAnyAssignment = false;
                    (snap.rows || []).forEach(row => {
                        if (String(row.rowType || 'operativo').toLowerCase() === 'placeholder') return;
                        const cell = (row.cells || row.dias || row.days || {})[date];
                        const rawCellText = String(cell?.code || cell?.turno || cell?.label || '').trim();
                        if (rawCellText && rawCellText !== '-' && rawCellText !== '—') hasAnyAssignment = true;
                        const code = codeOf(cell);
                        if (counts[code] !== undefined) counts[code] += 1;
                        if (isSupportRow(row) && ['M', 'T', 'N'].includes(code)) counts.supportWorking += 1;
                    });
                    if (!hasAnyAssignment) continue;
                    const missing = ['M', 'T', 'N'].filter(code => counts[code] < 1);
                    if (counts.D < 1) missing.push('D');
                    if (missing.length === 0) continue;
                    const weekStart = getMondayISO(date);
                    risks.push({
                        severity: 'critical',
                        type: 'DAILY_SHIFT_COVERAGE',
                        title: 'Cobertura diaria incompleta',
                        desc: `${hotel} - ${format(date)}: falta ${missing.map(code => shiftName[code]).join(', ')}. Actual: mañana ${counts.M}, tarde ${counts.T}, noche ${counts.N}, descanso ${counts.D}.`,
                        action: { fn: `window.goToRiskPreview('${hotel}', '${weekStart}')`, label: 'Ir a Vista Previa' }
                    });
                }
            });
            week = addDays(week, 7);
        }
    } catch (err) {
        console.warn('[DAILY_SHIFT_COVERAGE_RISKS]', err);
    }
    return risks;
};

window.renderDashboard = async () => {
    if (!window.TurnosDB) {
        console.error('[ADMIN ERROR] DAO (TurnosDB) no inicializado. Revisa el orden de scripts y posibles errores de sintaxis.');
        return;
    }
    // Evitar ejecuciones duplicadas en ráfaga (debouncing preventivo)
    const now = Date.now();
    if (window._lastDashboardRender && (now - window._lastDashboardRender < 500)) return;
    window._lastDashboardRender = now;

    const today = window.isoDate(new Date());
    
    try {
        // Carga rápida inicial en paralelo (turnos hoy, eventos activos, peticiones, empleados y logs recientes)
        const [eventos, peticiones, empleados, turnosHoy, logs, ausenciasDashboard] = await Promise.all([
            window.TurnosDB.fetchEventos(window.addIsoDays(today, -30), window.addIsoDays(today, 60)),
            window.TurnosDB.fetchPeticiones(),
            window.TurnosDB.getEmpleados(),
            window.TurnosDB.fetchRango(today, today),
            window.TurnosDB.fetchLogs ? window.TurnosDB.fetchLogs(20).catch(() => []) : Promise.resolve([]),
            window.TurnosDB.fetchBajasPermisos({ estadoFiltro: 'all' })
        ]);

        const idMap = new Map();
        const nameToIds = new Map();
        (empleados || []).forEach(e => {
            const normId = window.normalizeId(e.id);
            const normName = window.normalizeId(e.nombre);
            idMap.set(normId, e.id);
            if (!nameToIds.has(normName)) nameToIds.set(normName, new Set());
            nameToIds.get(normName).add(e.id);
        });
        const resolveId = (raw) => {
            if (!raw) return null;
            const norm = window.normalizeId(raw);
            if (idMap.has(norm)) return idMap.get(norm);
            const ids = nameToIds.get(norm);
            return (ids && ids.size === 1) ? Array.from(ids)[0] : norm;
        };

        const conflicts = await window.detectarConflictosOperativos(today, 'TODOS', (typeof eventos !== 'undefined' ? eventos : []), resolveId, turnosHoy, empleados);
        const changes = window.getExcelDiff ? window.getExcelDiff() : [];

        // --- BLOQUE A: ESTADO DEL SISTEMA ---
        const activeEmps = (empleados || []).filter(e => e.activo !== false && e.id !== '¿?');
        const totalEmps = activeEmps.length;
        const empsConId = activeEmps.filter(e => e.id_interno && String(e.id_interno).trim() !== '').length;
        const integrity = totalEmps > 0 ? Math.round((empsConId / totalEmps) * 100) : 100;

        if ($('#stat-cloud-status')) $('#stat-cloud-status').textContent = 'Conectado';
        if ($('#stat-last-sync')) $('#stat-last-sync').textContent = new Date().toLocaleTimeString();
        const localExcelChanges = changes.length;
        if ($('#stat-pending-publish')) {
            const _bs = window.__publishBannerState;
            const _known = _bs && _bs.lastData && typeof _bs.lastData.count === 'number';
            const _el = $('#stat-pending-publish');
            if (_known) {
                // Mantener el ultimo valor confirmado mientras se vuelve a comprobar
                _el.textContent = _bs.lastData.count;
                _el.style.color = _bs.lastData.count > 0 ? '#ef4444' : 'inherit';
            } else {
                _el.innerHTML = '<span style="font-size:0.95rem; font-weight:700; color:var(--text-dim);"><i class="fas fa-circle-notch fa-spin" style="margin-right:6px;"></i>Comprobando…</span>';
                _el.style.color = 'inherit';
            }
        }
        if (window.renderPublishStatusBanner) {
            window.__publishBannerState.checking = true;
            window.renderPublishStatusBanner();
        }
        if (localExcelChanges > 0) {
            allRisks.push({
                severity: 'warning',
                type: 'LOCAL_EXCEL_CHANGES',
                title: 'Cambios en Excel sin publicar',
                desc: `Hay ${localExcelChanges} fila(s) con cambios pendientes en la planificación de Excel que aún no se han publicado como Snapshot.`,
                action: { fn: `window.switchSection('preview')`, label: 'Ir a Publicar' }
            });
        }
        if ($('#stat-integrity-score')) $('#stat-integrity-score').textContent = `${integrity}%`;
        if ($('#stat-panel-version')) $('#stat-panel-version').textContent = typeof window.getAdminPanelVersion === 'function' ? window.getAdminPanelVersion() : 'v?';

        const pendingReqs = (peticiones || []).filter(p => p.estado === 'pendiente' || p.estado === 'PENDIENTE').length;
        if ($('#stat-pending-requests')) {
            $('#stat-pending-requests').textContent = pendingReqs;
            $('#stat-pending-requests').style.color = pendingReqs > 0 ? '#f59e0b' : 'inherit';
        }

        // --- BLOQUE E: ACCIONES RÁPIDAS ---
        const quickActions = $('#dashboard-quick-actions');
        if (quickActions) {
            quickActions.innerHTML = `
                <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap:15px;">
                    <button class="btn-premium" onclick="window.switchSection('excel')" style="height:100px; flex-direction:column; gap:8px; border-radius:16px;">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:28px; height:28px;"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>
                        <span style="font-size:0.8rem; font-weight:800;">Gestión Excel</span>
                    </button>
                    <button class="btn-premium" onclick="window.switchSection('preview')" style="height:100px; flex-direction:column; gap:8px; border-radius:16px;">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:28px; height:28px;"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                        <span style="font-size:0.8rem; font-weight:800;">Vista Previa</span>
                    </button>
                    <button class="btn-premium" onclick="window.switchSection('employees')" style="height:100px; flex-direction:column; gap:8px; border-radius:16px;">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:28px; height:28px;"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>
                        <span style="font-size:0.8rem; font-weight:800;">Empleados</span>
                    </button>
                    <button class="btn-premium" onclick="window.open('https://cumbriaspahotel.github.io/Turnos-new/', '_blank')" style="height:100px; flex-direction:column; gap:8px; background:var(--accent); color:white; border-radius:16px; border:none;">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:28px; height:28px;"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                        <span style="font-size:0.8rem; font-weight:800;">Vista Pública</span>
                    </button>
                </div>
            `;
        }

        const finDeAno = `${today.slice(0, 4)}-12-31`;
        const ausenciasPendientes = (ausenciasDashboard || []).filter(e => {
            const tipo = String(e.tipo || '').toUpperCase();
            if (!['BAJA', 'PERM', 'PERMISO', 'IT', 'BAJA_MEDICA', 'FORMACION', 'AUSENCIA', 'OTRO'].includes(tipo)) return false;
            const estado = String(e.estado || 'activo').toLowerCase();
            if (!['activo', 'activa', 'pendiente'].includes(estado)) return false;
            return e.fecha_inicio && e.fecha_inicio <= finDeAno && (e.fecha_fin || e.fecha_inicio) >= today;
        }).length;
        if ($('#stat-today-activity')) $('#stat-today-activity').textContent = ausenciasPendientes;

        // --- BLOQUE D: ACTIVIDAD / AUDITORÍA ---
        const timeline = $('#dashboard-timeline');
        if (timeline) {
            try {

                if (!logs || logs.length === 0) {
                    timeline.innerHTML = '<div style="padding:40px; text-align:center; opacity:0.5; font-size:0.9rem;"><i class="fas fa-history fa-2x" style="display:block; margin-bottom:12px;"></i>Sin actividad reciente.</div>';
                } else {
                    timeline.innerHTML = logs.map(log => `
                        <div class="activity-log-item ${log.revertida ? 'warn' : 'ok'}" style="display: flex; align-items: center; justify-content: space-between; padding: 12px 24px; border-bottom: 1px solid #f1f5f9;">
                            <div style="display: flex; align-items: center; gap: 16px;">
                                <div style="width: 40px; height: 40px; border-radius: 50%; background: ${log.revertida ? '#fee2e2' : '#f0fdf4'}; display: flex; align-items: center; justify-content: center; color: ${log.revertida ? '#ef4444' : '#10b981'};">
                                    <i class="fas ${log.revertida ? 'fa-undo' : 'fa-check'}"></i>
                                </div>
                                <div>
                                    <div style="font-weight: 800; color: #334155; font-size: 0.9rem;">${log.revertida ? 'Publicación Revertida' : 'Sincronización Cloud'}</div>
                                    <div style="font-size: 0.75rem; color: #64748b;">${log.cambios_totales} turnos • por ${log.usuario || 'Admin'} • ID: ${log.id ? log.id.slice(0,8) : '-'}</div>
                                </div>
                            </div>
                            <div style="text-align: right;">
                                <div style="font-size: 0.75rem; font-weight: 700; color: #94a3b8;">${new Date(log.fecha).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</div>
                                ${log.revertida ? '<span style="font-size: 0.65rem; color: #ef4444; font-weight: 700;">REVERTIDA</span>' : `<button class="btn-text" style="font-size: 0.65rem; color: #ef4444; font-weight: 700; text-decoration: underline;" onclick="window.revertirPublicacion('${log.id}')">REVERTIR</button>`}
                            </div>
                        </div>
                    `).join('');
                }
            } catch (err) {
                console.error('[AUDITORIA ERROR]', err);
                timeline.innerHTML = '<div style="padding:40px; text-align:center; color:var(--error); font-size:0.8rem;">Auditoría no disponible.</div>';
            }
        }

        // --- BLOQUE B: RIESGO OPERATIVO (FASE INMEDIATA) ---
        let allRisks = [
            ...conflicts.CRITICAL.map(c => ({ ...c, severity: 'critical' })),
            ...conflicts.WARNING.map(c => ({ ...c, severity: 'warning' })),
            ...conflicts.INFO.map(c => ({ ...c, severity: 'info' }))
        ];

        const empsSinIdInterno = (empleados || []).filter(e => (!e.id_interno || String(e.id_interno).trim() === '') && e.activo !== false && e.id !== '¿?');
        if (empsSinIdInterno.length > 0) {
            allRisks.push({
                severity: 'info',
                type: 'SIN_ID_INTERNO',
                empId: empsSinIdInterno[0].id || empsSinIdInterno[0].nombre,
                title: 'Mapeo de ID Interno',
                desc: `Faltan asignar ${empsSinIdInterno.length} IDs internos persistentes.`
            });
        }

        const plazaPendiente = (empleados || []).find(e => e.id === '¿?' && e.activo !== false);
        if (plazaPendiente) {
            allRisks.push({
                severity: 'info',
                type: 'PLAZA_PENDIENTE',
                empId: '¿?',
                title: 'Plaza Pendiente de Definir',
                desc: `Existe un registro provisional (${plazaPendiente.id}) para planificación de coberturas.`
            });
        }

        const renderRiskCards = (risks) => {
            const riskContainer = $('#risk-alerts-container');
            const counts = { critical: 0, warning: 0, info: 0 };
            risks.forEach(r => { counts[r.severity] = (counts[r.severity] || 0) + 1; });

            if (riskContainer) {
                if (risks.length === 0) {
                    riskContainer.innerHTML = `
                        <div class="alert-card severity-info" style="cursor: default; opacity: 0.8;">
                            <div class="alert-icon"><i class="fas fa-check-double"></i></div>
                            <div class="alert-content">
                                <div class="alert-title">Operación Estable</div>
                                <div class="alert-desc">No se han detectado conflictos operativos ni riesgos en el sistema.</div>
                            </div>
                        </div>
                    `;
                } else {
                    riskContainer.innerHTML = risks.map(r => `
                        <div class="alert-card severity-${r.severity}">
                            <div class="alert-icon">
                                <i class="fas ${r.severity === 'critical' ? 'fa-exclamation-triangle' : (r.severity === 'warning' ? 'fa-exclamation-circle' : 'fa-info-circle')}"></i>
                            </div>
                            <div class="alert-content">
                                <div class="alert-title">${escapeHtml(r.title)}</div>
                                <div class="alert-desc">${escapeHtml(r.desc)}</div>
                            </div>
                            <div class="alert-actions">
                                <button class="alert-btn primary" onclick="${r.action ? r.action.fn : (r.empId ? `window.goToOperationalIssue('${r.empId}', '${r.fecha || ''}', '${r.type || ''}')` : `window.switchSection('preview')`)}">
                                    ${r.action ? r.action.label : 'Ver Detalle'}
                                </button>
                            </div>
                        </div>
                    `).join('');
                }
            }

            if ($('#count-critical')) $('#count-critical').textContent = `${counts.critical} Críticos`;
            if ($('#count-warning')) $('#count-warning').textContent = `${counts.warning} Avisos`;
            if ($('#count-info')) $('#count-info').textContent = `${counts.info} Info`;
            if ($('#stat-critical-count')) {
                $('#stat-critical-count').textContent = counts.critical;
                $('#stat-critical-count').style.color = counts.critical > 0 ? '#ef4444' : '#10b981';
            }
        };

        // Renderizado inicial inmediato
        renderRiskCards(allRisks);

        // --- 4. ESTADO DE SINCRONIZACIÓN ---
        const syncStatus = window.TurnosDB._channel?.status || (window.realtimeActivo ? 'ok' : 'connecting');
        if ($('#sync-cloud-status')) {
            $('#sync-cloud-status').textContent = (syncStatus === 'ok' || syncStatus === 'SUBSCRIBED') ? 'ACTIVO' : 'RECONECTANDO';
            $('#sync-cloud-status').style.color = (syncStatus === 'ok' || syncStatus === 'SUBSCRIBED') ? '#10b981' : '#f59e0b';
        }
        if ($('#sync-last-time')) $('#sync-last-time').textContent = new Date().toLocaleTimeString();

        // --- FASE 2 ASÍNCRONA: ANÁLISIS DE RIESGOS A LARGO PLAZO Y PUBLICACIÓN GLOBAL ---
        // Ventana de avisos de riesgo operativo: desde hoy hasta 6 meses
        const addMonthsISO = (dateStr, months) => {
            const d = new Date(`${dateStr}T12:00:00`);
            const day = d.getDate();
            d.setDate(1);
            d.setMonth(d.getMonth() + months);
            const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
            d.setDate(Math.min(day, maxDay));
            return window.isoDate ? window.isoDate(d) : d.toISOString().slice(0, 10);
        };
        const riskWindowEnd = addMonthsISO(today, 6);
        const isWeekInRiskWindow = (weekStart) => {
            if (!weekStart) return false;
            const ws = String(weekStart).slice(0, 10);
            const we = window.addIsoDays ? window.addIsoDays(ws, 6) : ws;
            return we >= today && ws <= riskWindowEnd;
        };

        (async () => {
            try {
                const [pendingAssignments, coverageRisks, globalStatus] = await Promise.all([
                    window.getCurrentYearPendingAssignments ? window.getCurrentYearPendingAssignments(new Date().getFullYear(), riskWindowEnd) : Promise.resolve({ count: 0, items: [] }),
                    window.getDailyShiftCoverageRisks ? window.getDailyShiftCoverageRisks(today, riskWindowEnd) : Promise.resolve([]),
                    window.getGlobalPendingPublicationStatus ? window.getGlobalPendingPublicationStatus() : Promise.resolve({ totalPendingChanges: 0, totalOutdatedSnapshots: 0, outdatedSnapshots: [], byHotelWeek: [] })
                ]);

                window.__lastGlobalStatus = globalStatus;
                window._dashboardPendingAssignments = pendingAssignments.items || [];

                if (pendingAssignments.count > 0) {
                    const sample = pendingAssignments.items.slice(0, 6)
                        .map(item => `${window.fmtDateLegacy(item.fecha)} ${item.empleado}`)
                        .join(' · ');
                    const endLabel = window.fmtDateLegacy ? window.fmtDateLegacy(riskWindowEnd) : riskWindowEnd;
                    allRisks.push({
                        severity: 'warning',
                        type: 'PENDING_ASSIGNMENTS_YEAR',
                        title: 'Días pendientes de asignar',
                        desc: `${pendingAssignments.count} día(s) sin turno asignado hasta ${endLabel}. ${sample}${pendingAssignments.count > 6 ? ' · ...' : ''}`,
                        action: { fn: `window.goToPendingAssignmentsExcel()`, label: 'Ir al Excel' }
                    });
                }

                (coverageRisks || []).forEach(risk => {
                    allRisks.push(risk);
                });

                const outdatedInWindow = (globalStatus.outdatedSnapshots || []).filter(os => isWeekInRiskWindow(os.weekStart));
                const unpublishedInWindow = (globalStatus.byHotelWeek || []).filter(b => !b.snapshotExists && isWeekInRiskWindow(b.weekStart));

                outdatedInWindow.forEach(os => {
                    const snapDate = os.snapshotDate ? new Date(os.snapshotDate).toLocaleDateString() : '?';
                    const msg = `Snapshot desactualizado: ${os.hotel} semana ${os.weekStart} — publicado ${snapDate} pero hay ${os.pendingCount} evento(s) activo(s) posteriores. Debe republicarse.`;
                    allRisks.push({
                        severity: 'critical', type: 'SNAPSHOT_OUTDATED', title: 'Snapshot Desactualizado',
                        desc: msg,
                        action: { fn: `window.goToRiskPreview('${os.hotel}', '${os.weekStart}')`, label: 'Ir a Vista Previa' }
                    });
                });

                unpublishedInWindow.forEach(b => {
                    const formattedWeek = window.formatDateES ? window.formatDateES(b.weekStart) : b.weekStart;
                    allRisks.push({
                        severity: 'warning',
                        type: 'NO_SNAPSHOT',
                        title: 'Semana sin publicar',
                        desc: `${b.hotel} (Semana del ${formattedWeek}) tiene turnos cargados pero aún no se han publicado a los empleados.`,
                        action: { fn: `window.goToRiskPreview('${b.hotel}', '${b.weekStart}')`, label: 'Ir a Vista Previa' }
                    });
                });

                if (window.validateSystemHealth) {
                    const _healthWeekStart = window._previewDate
                        ? (window.isoDate ? window.isoDate(window.getMonday(new Date(window._previewDate + 'T12:00:00'))) : window._previewDate)
                        : today;
                    const _healthWeekEnd = window.addIsoDays ? window.addIsoDays(_healthWeekStart, 6) : _healthWeekStart;
                    const systemHealth = await window.validateSystemHealth(_healthWeekStart, _healthWeekEnd);
                    systemHealth.criticals.filter(m => !m.includes('Snapshot desactualizado') && !m.includes('cambio(s) pendiente')).forEach(msg => {
                        allRisks.push({ severity: 'critical', type: 'SYSTEM_HEALTH', title: 'Problema del Sistema', desc: msg });
                    });
                    systemHealth.warnings.filter(m => !m.includes('Snapshot desactualizado') && !m.includes('cambio(s) pendiente')).forEach(msg => {
                        allRisks.push({ severity: 'warning', type: 'SYSTEM_HEALTH', title: 'Aviso del Sistema', desc: msg });
                    });
                }

                renderRiskCards(allRisks);

                const localExcelChanges = window.getExcelDiff ? window.getExcelDiff().length : 0;
                const _globalChanges = outdatedInWindow.length + unpublishedInWindow.length;
                const _finalCount = _globalChanges + localExcelChanges;
                const pendingDetails = [
                    ...(localExcelChanges > 0 ? [`Excel local: ${localExcelChanges} fila(s) sin publicar`] : []),
                    ...outdatedInWindow.map(os => `${os.hotel} (sem. ${os.weekStart}): snapshot desactualizado (${os.pendingCount} evento(s))`),
                    ...unpublishedInWindow.map(b => `${b.hotel} (sem. ${b.weekStart}): semana sin publicar`)
                ];
                const pendingTooltip = pendingDetails.length > 0
                    ? pendingDetails.join('\n')
                    : 'Sin cambios pendientes de publicar (hoy hasta 6 meses)';
                if ($('#stat-pending-publish')) {
                    const statEl = $('#stat-pending-publish');
                    statEl.textContent = _finalCount;
                    statEl.style.color = _finalCount > 0 ? '#ef4444' : 'inherit';
                    statEl.title = pendingTooltip;
                    if (statEl.parentElement) statEl.parentElement.title = pendingTooltip;
                }

                // Franja de aviso de cambios pendientes de publicar
                if (window.renderPublishStatusBanner) {
                    window.__publishBannerState.checking = false;
                    const _lastCandidates = [...outdatedInWindow, ...unpublishedInWindow]
                        .map(x => x.lastChangeAt).filter(Boolean).sort();
                    window.renderPublishStatusBanner({
                        count: _finalCount,
                        details: pendingDetails,
                        lastChangeAt: _lastCandidates.length ? _lastCandidates[_lastCandidates.length - 1] : null,
                        localExcelChanges,
                        publishedUntil: globalStatus ? globalStatus.globalPublishedUntil : null
                    });
                }

                if ($('#stat-published-until')) {
                    const pubDate = globalStatus ? globalStatus.globalPublishedUntil : null;
                    let formattedPub = 'Sin cobertura';
                    if (pubDate) {
                        const parts = String(pubDate).split('-');
                        if (parts.length === 3) {
                            const monthsShort = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
                            const monthIdx = parseInt(parts[1], 10) - 1;
                            const monthStr = monthsShort[monthIdx] || parts[1];
                            formattedPub = `${parts[2].padStart(2, '0')} ${monthStr} ${parts[0]}`;
                        } else {
                            formattedPub = pubDate;
                        }
                    }
                    const el = $('#stat-published-until');
                    el.textContent = formattedPub;
                    el.style.fontSize = '1.1rem';
                    el.style.whiteSpace = 'nowrap';
                }

                if ($('#sync-pending-changes')) {
                    $('#sync-pending-changes').textContent = _globalChanges;
                    $('#sync-pending-changes').style.color = _globalChanges > 0 ? '#ef4444' : 'inherit';
                    $('#sync-pending-changes').title = pendingTooltip;
                }
            } catch (bgErr) {
                console.warn('[Dashboard Background Analysis Error]', bgErr);
                if (window.__publishBannerState) {
                    window.__publishBannerState.checking = false;
                    window.__publishBannerState.checkFailed = true;
                    if (window.renderPublishStatusBanner) window.renderPublishStatusBanner();
                }
            }
        })();

    } catch (err) {
        console.error('[ADMIN ERROR] Dashboard Render Failure', {
            message: err.message,
            stack: err.stack,
            context: 'renderDashboard',
            timestamp: new Date().toISOString()
        });
    }
};


// --- AVISO DE CAMBIOS PENDIENTES DE PUBLICAR (franja bajo los indicadores) ---
// El aviso naranja solo desaparece cuando una comprobacion posterior a la publicacion
// confirma 0 cambios pendientes. Pulsar el boton o iniciar la sincronizacion no lo oculta.
window.__publishBannerState = window.__publishBannerState || { inProgress: false, progress: '', errors: [], lastData: null, successAt: null };

window.renderPublishStatusBanner = (data) => {
    const host = document.getElementById('publish-status-banner');
    if (!host) return;
    const st = window.__publishBannerState;
    if (data) st.lastData = data;
    const d = st.lastData || { count: 0, details: [] };
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtDateTime = (iso) => {
        if (!iso) return null;
        const dt = new Date(iso);
        if (isNaN(dt.getTime())) return null;
        const p = (n) => String(n).padStart(2, '0');
        return `${p(dt.getDate())}/${p(dt.getMonth() + 1)}/${dt.getFullYear()} ${p(dt.getHours())}:${p(dt.getMinutes())}`;
    };

    host.style.display = 'block';

    // Primera comprobacion aun sin resultado: franja neutra de busqueda
    if (st.checking && !st.lastData && !st.inProgress) {
        host.innerHTML = `
            <div role="status" style="display:flex; align-items:center; gap:12px; padding:14px 18px; border-radius:14px; background:#f1f5f9; border:1px dashed #94a3b8; color:#334155; font-weight:700; font-size:0.9rem;">
                <i class="fas fa-circle-notch fa-spin" style="color:#64748b;"></i>
                <span>Comprobando si hay cambios pendientes de publicar…</span>
                <span style="font-weight:500; font-size:0.78rem; color:#64748b;">Revisando semanas y snapshots de ambos hoteles</span>
            </div>`;
        return;
    }
    if (!st.lastData && st.checkFailed && !st.inProgress) {
        host.innerHTML = `
            <div role="alert" style="padding:12px 18px; border-radius:14px; background:#fef2f2; border:1px solid #fecaca; color:#b91c1c; font-weight:700; font-size:0.85rem;">
                ⚠️ No se ha podido comprobar si hay cambios pendientes de publicar. Recarga el panel para reintentarlo.
            </div>`;
        return;
    }
    const recheckTag = (st.checking && !st.inProgress)
        ? '<span style="margin-left:10px; font-size:0.72rem; font-weight:600; opacity:0.75;"><i class="fas fa-circle-notch fa-spin"></i> comprobando…</span>'
        : '';

    const showPending = st.inProgress || (d.count || 0) > 0 || st.errors.length > 0;

    if (!showPending) {
        const when = st.successAt ? ` · Publicado a las ${fmtDateTime(st.successAt).slice(11)}` : '';
        host.innerHTML = `
            <div role="status" style="display:flex; align-items:center; gap:12px; padding:12px 18px; border-radius:14px; background:#ecfdf5; border:1px solid #a7f3d0; color:#047857; font-weight:700; font-size:0.9rem;">
                <span style="font-size:1.1rem;">✅</span>
                <span>Todos los cambios están publicados${esc(when)}</span>${recheckTag}
            </div>`;
        return;
    }

    const lastTxt = fmtDateTime(d.lastChangeAt);
    const detailList = (d.details || []).slice(0, 6).map(x => `<li>${esc(x)}</li>`).join('')
        + ((d.details || []).length > 6 ? `<li>… y ${(d.details.length - 6)} más</li>` : '');
    const errorsHtml = st.errors.length
        ? `<div style="margin-top:10px; padding:10px 12px; border-radius:10px; background:#fef2f2; border:1px solid #fecaca; color:#b91c1c; font-size:0.8rem;">
               <strong>No se ha podido completar la publicación:</strong>
               <ul style="margin:6px 0 0; padding-left:18px;">${st.errors.slice(0, 6).map(e => `<li>${esc(e)}</li>`).join('')}</ul>
           </div>`
        : '';
    const btnLabel = st.inProgress ? `⏳ Publicando… ${esc(st.progress)}` : 'ACTUALIZAR AHORA';

    host.innerHTML = `
        <div role="alert" style="padding:16px 20px; border-radius:14px; background:#fff7ed; border:2px solid #f97316; border-left:8px solid #ea580c; box-shadow:0 4px 14px rgba(234,88,12,0.15);">
            <div style="display:flex; align-items:center; gap:16px; flex-wrap:wrap;">
                <div style="flex:1; min-width:260px;">
                    <div style="font-size:1rem; font-weight:900; color:#c2410c; letter-spacing:0.02em;">🟠 HAY CAMBIOS PENDIENTES DE PUBLICAR${recheckTag}</div>
                    <div style="margin-top:6px; display:flex; gap:18px; flex-wrap:wrap; font-size:0.85rem; color:#7c2d12;">
                        <span><strong>${esc(d.count || 0)}</strong> cambio(s) pendiente(s)</span>
                        <span>Último cambio: <strong>${esc(lastTxt || 'sin fecha registrada')}</strong></span>
                    </div>
                    <div style="margin-top:6px; font-size:0.8rem; color:#9a3412;">La información publicada (vista pública de empleados) todavía no está actualizada.</div>
                    ${detailList ? `<details style="margin-top:6px; font-size:0.78rem; color:#9a3412;"><summary style="cursor:pointer;">Ver detalle</summary><ul style="margin:6px 0 0; padding-left:18px;">${detailList}</ul></details>` : ''}
                </div>
                <button id="btnPublishAllPending" type="button" onclick="window.publishAllPendingChanges()" ${st.inProgress ? 'disabled' : ''}
                    style="padding:12px 22px; border:none; border-radius:12px; background:${st.inProgress ? '#fdba74' : '#ea580c'}; color:#fff; font-weight:900; font-size:0.9rem; cursor:${st.inProgress ? 'wait' : 'pointer'}; white-space:nowrap;">
                    ${btnLabel}
                </button>
            </div>
            ${errorsHtml}
        </div>`;
};

window.publishAllPendingChanges = async () => {
    const st = window.__publishBannerState;
    if (st.inProgress) return;
    st.inProgress = true;
    st.errors = [];
    st.successAt = null;
    st.progress = 'preparando';
    window.renderPublishStatusBanner();

    const today = window.isoDate(new Date());
    const windowEnd = (() => {
        const dt = new Date(`${today}T12:00:00`);
        const day = dt.getDate();
        dt.setDate(1); dt.setMonth(dt.getMonth() + 6);
        dt.setDate(Math.min(day, new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate()));
        return window.isoDate(dt);
    })();
    const inWindow = (ws) => {
        if (!ws) return false;
        const w = String(ws).slice(0, 10);
        return window.addIsoDays(w, 6) >= today && w <= windowEnd;
    };
    const fetchPendingTargets = async () => {
        window.__lastGlobalStatus = null;
        const status = await window.getGlobalPendingPublicationStatus();
        const map = new Map();
        [...(status.byHotelWeek || []), ...(status.outdatedSnapshots || [])]
            .filter(b => inWindow(b.weekStart))
            .forEach(b => map.set(`${b.hotel}::${b.weekStart}`, { hotel: b.hotel, weekStart: b.weekStart }));
        return Array.from(map.values()).sort((a, b) => a.weekStart.localeCompare(b.weekStart) || a.hotel.localeCompare(b.hotel));
    };

    try {
        // 1. Filas editadas en Excel local sin guardar: se sincronizan igual que en la publicacion semanal
        const changes = window.getExcelDiff ? window.getExcelDiff() : [];
        if (changes.length > 0) {
            st.progress = 'guardando Excel';
            window.renderPublishStatusBanner();
            const validationErrors = window.validatePublishChanges ? window.validatePublishChanges(changes) : [];
            if (validationErrors.length > 0) {
                st.errors = validationErrors;
                return;
            }
            const flatData = [];
            changes.forEach(c => {
                const dates = window.getFechasSemana(c.weekStart);
                dates.forEach((f, i) => {
                    if (c.row.values[i] !== c.orig.values[i]) {
                        flatData.push({ empleado_id: c.displayName, fecha: f, turno: c.row.values[i] || '', tipo: 'NORMAL', hotel_id: c.hotel });
                    }
                });
            });
            if (flatData.length > 0) {
                await window.TurnosDB.bulkUpsert(flatData);
                await window.TurnosDB.insertLog({
                    cambios_totales: flatData.length,
                    empleados_afectados: new Set(changes.map(c => c.displayName)).size,
                    estado: 'ok'
                });
            }
            if (window.cloneExcelRows && window._adminExcelEditableRows) {
                window._adminExcelBaseOriginalRows = window.cloneExcelRows(window._adminExcelEditableRows);
            }
        }

        // 2. Semanas/hotel pendientes (misma ventana que el contador: hoy + 6 meses)
        st.progress = 'analizando';
        window.renderPublishStatusBanner();
        const targets = await fetchPendingTargets();

        // 3. Publicar cada semana con las mismas validaciones bloqueantes que la Vista Previa
        let done = 0;
        for (const t of targets) {
            done++;
            st.progress = `${done}/${targets.length}`;
            window.renderPublishStatusBanner();
            const label = `${t.hotel} (sem. ${t.weekStart})`;
            try {
                if (window.invalidatePreviewSnapshotCache) window.invalidatePreviewSnapshotCache('publish_all_pending');
                const snapshots = await window.buildPublicationSnapshotPreview(t.weekStart, t.hotel);
                if (!snapshots || snapshots.length === 0) {
                    st.errors.push(`${label}: no hay datos para publicar.`);
                    continue;
                }
                const validation = await window.validatePublicationSnapshot(snapshots);
                if (!validation || !validation.ok) {
                    st.errors.push(`${label}: ${(validation?.errors || ['validación fallida']).join(' | ')}`);
                    continue;
                }
                const pending = await window.hasPendingPublicationChanges({
                    weekStart: t.weekStart,
                    weekEnd: window.addIsoDays(t.weekStart, 6),
                    hotels: snapshots.map(s => s.hotel_nombre || s.hotel_id),
                    snapshots
                });
                if (!pending || !pending.hasChanges) continue;
                for (const snap of snapshots) {
                    await window.TurnosDB.publishCuadranteSnapshot({
                        semanaInicio: snap.week_start,
                        semanaFin: snap.week_end,
                        hotel: snap.hotel_id,
                        snapshot: snap,
                        resumen: { emps: snap.rows.length },
                        usuario: 'ADMIN'
                    });
                }
            } catch (e) {
                st.errors.push(`${label}: ${e.message || e}`);
            }
        }

        // 4. Verificacion final: solo se confirma si ya no queda nada pendiente
        st.progress = 'verificando';
        window.renderPublishStatusBanner();
        if (window.invalidatePreviewSnapshotCache) window.invalidatePreviewSnapshotCache('publish_all_completed');
        await new Promise(r => setTimeout(r, 900));
        const remaining = await fetchPendingTargets();
        const localLeft = window.getExcelDiff ? window.getExcelDiff().length : 0;
        if (remaining.length === 0 && localLeft === 0 && st.errors.length === 0) {
            st.successAt = new Date().toISOString();
            st.lastData = { count: 0, details: [], lastChangeAt: null };
        } else if (st.errors.length === 0) {
            st.errors.push(`Siguen quedando ${remaining.length + localLeft} cambio(s) pendientes tras publicar. Revisa la Vista Previa.`);
        }
    } catch (err) {
        console.error('[PUBLISH_ALL_PENDING] Error:', err);
        st.errors.push(err.message || String(err));
    } finally {
        st.inProgress = false;
        st.progress = '';
        window.__lastGlobalStatus = null;
        window.renderPublishStatusBanner();
        if (window.renderExcelView) { try { window.renderExcelView(); } catch (_) {} }
        window._lastDashboardRender = 0;
        window.renderDashboard();
    }
};

// --- REACTIVIDAD REAL-TIME ---
window.aplicarCambioLocal = (payload) => {
    // console.log("Realtime Payload:", payload);
    // Solo refrescar dashboard si está visible para no saturar
    if ($('#section-home').classList.contains('active')) {
        if (window._dashRefreshTimer) clearTimeout(window._dashRefreshTimer);
        window._dashRefreshTimer = setTimeout(window.renderDashboard, 1000);
    window.initPreviewPickers();
    }
    if ($('#section-changes').classList.contains('active')) {
        if (window._changesRefreshTimer) clearTimeout(window._changesRefreshTimer);
        window._changesRefreshTimer = setTimeout(window.renderChanges, 1000);
    }
    if ($('#section-vacations').classList.contains('active')) {
        if (window._vacRefreshTimer) clearTimeout(window._vacRefreshTimer);
        window._vacRefreshTimer = setTimeout(window.renderVacations, 1000);
    }
    if ($('#section-bajas').classList.contains('active')) {
        if (window._bajasRefreshTimer) clearTimeout(window._bajasRefreshTimer);
        window._bajasRefreshTimer = setTimeout(window.renderBajas, 1000);
    }
};

// Hook into navigation
// Reactive hooks integrated in individual modules.

// --- BADGES Y NOTIFICACIONES ---
window.updateSidebarBadges = async () => {
    try {
        const peticiones = await window.TurnosDB.fetchPeticiones();
        const pending = peticiones.filter(p => p.estado === 'pendiente').length;
        const badge = $('#badge-requests');
        if (badge) {
            badge.textContent = pending;
            badge.style.display = pending > 0 ? 'flex' : 'none';
        }
    } catch (e) {
        console.warn("Error actualizando badges:", e);
    }
};

// ==========================================
// 10. HELPERS Y GESTIÓN DE PERFIL DE EMPLEADO
// ==========================================

window.escapeHtml = (str) => {
    if (!str) return '';
    return String(window.fixMojibake ? window.fixMojibake(str) : str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
};

window.renderEmployeeProfileField = ([label, value]) => {
    const displayValue = value === null || typeof value === 'undefined' || value === '' ? 'No definido' : value;
    return `
        <div class="emp-ficha-field">
            <label>${label}</label>
            <div class="emp-ficha-field-value">${displayValue}</div>
        </div>
    `;
};

window.employeeProfileTypeMeta = (tipo) => {
    const key = window.employeeNorm(tipo);
    if (key.includes('placeholder') || key.includes('vacante')) return { label: 'Placeholder', cls: 'placeholder' };
    if (key.includes('baja_empresa') || key.includes('inactivo')) return { label: 'Baja empresa', cls: 'baja_empresa' };
    if (key.includes('temporada')) return { label: 'Temporada', cls: 'temporada' };
    if (key.includes('apoyo')) return { label: 'Apoyo', cls: 'apoyo' };
    if (key.includes('ocasional')) return { label: 'Ocasional', cls: 'ocasional' };
    return { label: 'Fijo', cls: 'fijo' };
};

window.employeeProfileRoleMeta = (rol) => {
    const key = window.employeeNorm(rol);
    if (key.includes('refuerzo')) return { label: 'Refuerzo', cls: 'refuerzo' };
    if (key.includes('sust')) return { label: 'Sustituto', cls: 'sustituto' };
    if (key.includes('aus')) return { label: 'Ausente', cls: 'ausente' };
    if (key.includes('cambio')) return { label: 'Cambio', cls: 'cambio' };
    return { label: 'Titular', cls: 'titular' };
};

window.employeeRoleOptionsHTML = (selectedRole = 'titular') => {
    const selected = window.employeeConfiguredRole ? window.employeeConfiguredRole({ rol_operativo: selectedRole }) : 'titular';
    return [
        ['titular', 'Titular'],
        ['sustituto', 'Sustituto'],
        ['refuerzo', 'Refuerzo']
    ].map(([value, label]) => `<option value="${value}" ${selected === value ? 'selected' : ''}>${label}</option>`).join('');
};

window.employeeProfileLaborStatusMeta = (profile) => {
    const structural = window.getEmployeeStructuralType ? window.getEmployeeStructuralType(profile) : 'fijo';
    const inactive = profile?.activo === false || window.employeeNorm(profile?.estado_empresa || profile?.estado).includes('baja');
    if (structural === 'placeholder') return { label: 'Vacante operativa', cls: 'placeholder' };
    if (structural === 'baja_empresa' || inactive) return { label: 'Inactivo', cls: 'inactivo' };
    return { label: 'Activa', cls: 'activa' };
};

window.isExplicitRefuerzoEvent = (ev) => Boolean(
    ev?.isRefuerzo === true ||
    window.employeeNorm(ev?.origen) === 'refuerzo' ||
    window.employeeNorm(ev?.payload?.tipo_modulo) === 'refuerzo' ||
    window.employeeNorm(ev?.payload?.creado_desde) === 'admin_refuerzo' ||
    ev?.meta?.refuerzo === true ||
    /REFUERZO|COBERTURA_EXTRA/i.test(String(ev?.tipo || ''))
);

window.getEmployeeIdentityKeys = (profile) => new Set([
    window.normalizeId(profile?.uuid),
    window.normalizeId(profile?.id),
    window.normalizeId(profile?.id_interno),
    window.normalizeId(profile?.legacy_id),
    window.normalizeId(profile?.nombre)
].filter(Boolean));

window.eventHasEmployeeIdentity = (ev, identityKeys) => {
    const keys = [
        ev?.empleado_uuid,
        ev?.empleado_id,
        ev?.id_interno,
        ev?.legacy_id,
        ev?.payload?.empleado_uuid,
        ev?.payload?.empleado_id,
        ev?.payload?.empleado,
        ev?.payload?.empleado_nombre
    ].map(v => window.normalizeId(v)).filter(Boolean);
    return keys.some(key => identityKeys.has(key));
};

window.resolveEmployeeCanonicalId = (rawId, employees = window.empleadosGlobales || []) => {
    if (!rawId) return rawId;
    const norm = window.normalizeId || ((value) => String(value || '').trim().toLowerCase());
    const rawKey = norm(rawId);
    const found = (employees || []).find(emp => [
        emp?.id,
        emp?.nombre,
        emp?.id_interno,
        emp?.uuid,
        emp?.legacy_id
    ].map(norm).filter(Boolean).includes(rawKey));
    if (found) return found.id;
    // Búsqueda adicional por primer nombre (ej. "Sandra" â†’ empleado con nombre "Sandra García" o "S. Sánchez")
    const firstNameMatch = (employees || []).find(emp => {
        const fullName = String(emp?.nombre || '').trim();
        // Primer token que tenga más de 2 caracteres (evita iniciales como "S.")
        const firstName = fullName.split(/[\s.]+/).find(t => t.length > 2);
        return firstName && norm(firstName) === rawKey;
    });
    return firstNameMatch ? firstNameMatch.id : rawId;
};

window.getEmployeeName = (rawId, employees = window.empleadosGlobales || []) => {
    if (!rawId) return rawId;
    const norm = window.normalizeId || ((value) => String(value || '').trim().toLowerCase());
    const rawKey = norm(rawId);
    const found = (employees || []).find(emp => [
        emp?.id,
        emp?.nombre,
        emp?.id_interno,
        emp?.uuid,
        emp?.legacy_id
    ].map(norm).filter(Boolean).includes(rawKey));
    return found ? (found.nombre || found.displayName || found.id) : rawId;
};

window.getEmployeeLabel = (rawId, employees = window.empleadosGlobales || []) => {
    if (!rawId) return rawId;
    const norm = window.normalizeId || ((value) => String(value || '').trim().toLowerCase());
    const rawKey = norm(rawId);
    const found = (employees || []).find(emp => [
        emp?.id,
        emp?.nombre,
        emp?.id_interno,
        emp?.uuid,
        emp?.legacy_id
    ].map(norm).filter(Boolean).includes(rawKey));
    if (!found) return rawId;
    const name = found.nombre || found.displayName;
    if (found.id_interno && name && found.id_interno !== name && found.id !== name) {
        return `${rawId} (${name})`;
    }
    return name || found.id || rawId;
};

window.eventAffectsEmployeeProfile = (ev, profile, identityKeys = window.getEmployeeIdentityKeys(profile)) => {
    if (!ev || !profile) return false;
    if (window.eventHasEmployeeIdentity(ev, identityKeys) || window.eventHasDestinationIdentity(ev, identityKeys)) return true;
    if (window.eventoPerteneceAEmpleado && window.eventoPerteneceAEmpleado(ev, profile.id)) return true;
    const canonicalEmployee = window.resolveEmployeeCanonicalId(ev.empleado_id, window.empleadosGlobales || []);
    const canonicalDestination = window.resolveEmployeeCanonicalId(ev.empleado_destino_id || ev.sustituto_id || ev.sustituto || ev.payload?.sustituto, window.empleadosGlobales || []);
    return [canonicalEmployee, canonicalDestination].map(window.normalizeId).some(key => identityKeys.has(key));
};

window.employeeProfileVacationPeriods = (events, profile, year) => {
    const employees = window.empleadosGlobales || [];
    const identityKeys = window.getEmployeeIdentityKeys(profile);
    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;
    const isExcluded = (estado) => /^(anulad|rechazad|cancelad)/i.test(String(estado || ''));
    const isVac = (ev) => {
        const tipo = window.normalizeTipo ? window.normalizeTipo(ev?.tipo) : String(ev?.tipo || '').toUpperCase();
        return tipo === 'VAC' || tipo.startsWith('VAC');
    };
    const sourceBelongs = (ev) => {
        const canonical = window.resolveEmployeeCanonicalId(ev?.empleado_id || ev?.payload?.empleado_id || ev?.payload?.empleado, employees);
        return identityKeys.has(window.normalizeId(canonical));
    };
    const vacEvents = (events || [])
        .filter(ev => isVac(ev) && !isExcluded(ev.estado))
        .filter(ev => {
            const start = String(ev.fecha_inicio || '').slice(0, 10);
            const end = String(ev.fecha_fin || start).slice(0, 10);
            return start && end && start <= yearEnd && end >= yearStart;
        })
        .filter(sourceBelongs)
        .map(ev => ({
            ...ev,
            empleado_id: window.resolveEmployeeCanonicalId(ev.empleado_id, employees),
            empleado_destino_id: window.resolveEmployeeCanonicalId(ev.empleado_destino_id || ev.payload?.sustituto, employees)
        }));

    const grouped = window.groupConsecutiveEvents ? window.groupConsecutiveEvents(vacEvents) : vacEvents;
    const merged = [];
    grouped.forEach(g => {
        const start = String(g.fecha_inicio || '').slice(0, 10);
        const end = String(g.fecha_fin || start).slice(0, 10);
        if (!start) return;
        const empId = window.resolveEmployeeCanonicalId(g.empleado_id, employees);
        const hotel = g.hotel_origen || g.payload?.hotel_id || '';
        const tipo = (g.tipo || 'VAC').split(' ')[0];
        const existing = merged.find(m =>
            m.empleado_id === empId &&
            (m.hotel_origen || '') === hotel &&
            (m.tipo || '') === tipo &&
            (m.fecha_inicio <= end && (m.fecha_fin || m.fecha_inicio) >= start ||
             Math.abs(new Date(`${start}T12:00:00`) - new Date(`${m.fecha_fin || m.fecha_inicio}T12:00:00`)) <= 86400000)
        );
        if (existing) {
            if (start < existing.fecha_inicio) existing.fecha_inicio = start;
            if (end > (existing.fecha_fin || existing.fecha_inicio)) existing.fecha_fin = end;
            existing.ids = [...(existing.ids || [existing.id]), ...(g.ids || [g.id])].filter(Boolean);
            existing.isGroup = true;
            if (!existing.empleado_destino_id && g.empleado_destino_id) existing.empleado_destino_id = g.empleado_destino_id;
        } else {
            merged.push({
                ...g,
                empleado_id: empId,
                hotel_origen: hotel,
                tipo,
                fecha_inicio: start,
                fecha_fin: end,
                ids: g.ids || [g.id].filter(Boolean),
                isGroup: Boolean(g.isGroup)
            });
        }
    });
    return merged.sort((a, b) => String(a.fecha_inicio || '').localeCompare(String(b.fecha_inicio || '')));
};

window.eventHasDestinationIdentity = (ev, identityKeys) => {
    const keys = [
        ev?.empleado_destino_uuid,
        ev?.empleado_destino_id,
        ev?.sustituto_id,
        ev?.sustituto,
        ev?.payload?.empleado_destino_uuid,
        ev?.payload?.empleado_destino_id,
        ev?.payload?.sustituto_id,
        ev?.payload?.sustituto,
        ev?.payload?.sustituto_nombre
    ].map(v => window.normalizeId(v)).filter(Boolean);
    return keys.some(key => identityKeys.has(key));
};

window.employeeProfileHasSubstitute = (ev) => Boolean(
    ev?.empleado_destino_id ||
    ev?.sustituto_id ||
    ev?.sustituto ||
    ev?.payload?.empleado_destino_id ||
    ev?.payload?.sustituto_id ||
    ev?.payload?.sustituto ||
    ev?.payload?.sustituto_nombre
);

window.employeeProfileEventLabel = (ev) => {
    const tipo = window.normalizeTipo ? window.normalizeTipo(ev?.tipo) : window.employeeNorm(ev?.tipo).toUpperCase();
    if (tipo === 'VAC') return 'Vacaciones';
    if (tipo === 'BAJA' || tipo === 'IT') return 'Baja / IT';
    if (tipo === 'PERM' || tipo === 'PERMISO') return 'Permiso';
    if (tipo === 'OTRO') return 'Otra ausencia';
    if (tipo === 'CAMBIO_TURNO' || tipo === 'CAMBIO') return 'Cambio de turno';
    if (tipo === 'INTERCAMBIO_TURNO' || tipo === 'INTERCAMBIO') return 'Intercambio';
    if (/REFUERZO/.test(tipo)) return 'Refuerzo';
    if (/COBERTURA/.test(tipo)) return 'Cobertura';
    return String(ev?.tipo || 'Evento');
};

window.employeeProfileReadableSource = (ev) => {
    return ev?.payload?.creado_desde || ev?.origen || ev?.payload?.tipo_modulo || 'manual';
};

window.employeeProfileActorLabel = (ev) => {
    const titular = ev?.empleado_id || ev?.payload?.empleado_id || '';
    const destino = ev?.empleado_destino_id || ev?.sustituto_id || ev?.sustituto || ev?.payload?.empleado_destino_id || ev?.payload?.sustituto_id || ev?.payload?.sustituto || '';
    const solicitante = ev?.payload?.solicitante || ev?.payload?.solicitado_por || ev?.payload?.creado_por || ev?.created_by || '';
    const companero = ev?.payload?.companero || ev?.payload?.['compañero'] || ev?.payload?.['compañero'] || ev?.payload?.destinatario || '';
    if (/CAMBIO|INTERCAMBIO/i.test(String(ev?.tipo || ''))) {
        if (solicitante || companero) return `Solicita ${solicitante || titular || 'N/D'}${companero ? ` con ${companero}` : ''}`;
        if (titular && destino) return `${titular} â†” ${destino}`;
    }
    if ((/VAC|BAJA|PERM|IT|COBERTURA|SUSTITUCION/i.test(String(ev?.tipo || ''))) && titular && destino) {
        return `${destino} cubre a ${titular}`;
    }
    if (titular) return titular;
    return 'Sin actor claro';
};

window.employeeProfileDateRangeLabel = (start, end) => {
    if (!start) return 'No informado';
    if (!end || end === start) return window.fmtDateLegacy(start);
    return `${window.fmtDateLegacy(start)} — ${window.fmtDateLegacy(end)}`;
};

window.employeeProfileShiftCodeMeta = (value) => {
    const raw = String(value || '').trim();
    if (/^(OTRO|OTRA AUSENCIA)$/i.test(raw)) return { code: 'OTRO', cls: 'event', label: 'Otra ausencia' };
    const code = window.normalizePreviewTurno ? window.normalizePreviewTurno(raw) : raw.toUpperCase();
    if (code === 'M') return { code: 'M', cls: 'm', label: 'Mañana' };
    if (code === 'T') return { code: 'T', cls: 't', label: 'Tarde' };
    if (code === 'N') return { code: 'N', cls: 'n', label: 'Noche' };
    if (code === 'MN' || code === 'M/N' || code === 'M+N') return { code: 'MN', cls: 'mn', label: 'Mañana + Noche', isNight: true };
    if (code === 'D') return { code: 'D', cls: 'd', label: 'Descanso' };
    if (code === 'TP' || raw === 'T/P') return { code: 'TP', cls: 'tp', label: 'T/P' };
    if (code.startsWith('VAC')) return { code: 'VAC', cls: 'v', label: 'Vacaciones' };
    if (code.startsWith('BAJA') || code.startsWith('IT') || code.startsWith('PERM')) return { code: 'BAJA', cls: 'b', label: 'Baja / Permiso' };
    return { code: raw || '—', cls: 'x', label: raw || '—' };
};

window.loadEmployeeProfileBaseRows = async (empId, refISO, forceRefresh = false) => {
    if (!window.TurnosDB?.fetchTurnosBase) return [];
    const profile = (window.empleadosGlobales || []).find(e =>
        window.normalizeId(e.id) === window.normalizeId(empId) ||
        window.normalizeId(e.nombre) === window.normalizeId(empId)
    );
    if (!profile) return [];

    const refDate = new Date(`${refISO}T12:00:00`);
    const selectedYear = Number(window._employeeProfileYear || refDate.getFullYear());
    const yearsToLoad = [refDate.getFullYear(), selectedYear].filter(Number.isFinite);
    const startYear = Math.min(...yearsToLoad);
    const endYear = Math.max(...yearsToLoad);
    const startISO = `${startYear}-01-01`;
    const endISO = `${endYear}-12-31`;
    const year1 = refDate.getFullYear();
    const year2 = window._employeeProfileYear || year1;
    const cacheKey = `${startISO}|${endISO}|${year1}|${year2}`;

    const cached = window._employeeProfileDataCache;
    if (!forceRefresh && cached && cached.key === cacheKey && (Date.now() - cached.ts) < 60000) {
        window._employeeProfileBaseRows = cached.rows;
        window._employeeProfileYearEvents = cached.events;
        return window._employeeProfileBaseRows;
    }

    // The current employee hotel must not hide shifts from before a transfer.
    // Keep other employees too: the resolver needs their shifts for substitutions.
    const rowsPromise = window.TurnosDB.fetchTurnosBase(startISO, endISO, null);
    const eventsPromise = (async () => {
        try {
            if (year1 === year2) {
                const evts = await window.TurnosDB.fetchEventos(`${year1}-01-01`, `${year1}-12-31`);
                return Array.isArray(evts) ? evts : [];
            }
            const [evts1, evts2] = await Promise.all([
                window.TurnosDB.fetchEventos(`${year1}-01-01`, `${year1}-12-31`).catch(err => { console.error(err); return null; }),
                window.TurnosDB.fetchEventos(`${year2}-01-01`, `${year2}-12-31`).catch(err => { console.error(err); return null; })
            ]);
            if (evts1 === null || evts2 === null) {
                console.error('[loadEmployeeProfileBaseRows] Fallo parcial en consulta múltiple.');
                throw new Error("FETCH_PARTIAL_FAILURE");
            }
            return [...(Array.isArray(evts1) ? evts1 : []), ...(Array.isArray(evts2) ? evts2 : [])];
        } catch (e) {
            console.warn('[loadEmployeeProfileBaseRows] Error cargando eventos anuales:', e);
            return window._employeeProfileYearEvents || [];
        }
    })();

    const [rows, yearEvents] = await Promise.all([rowsPromise, eventsPromise]);
    window._employeeProfileBaseRows = Array.isArray(rows) ? rows : [];
    window._employeeProfileYearEvents = Array.isArray(yearEvents) ? yearEvents : [];
    window._employeeProfileBaseIndexCache = null;
    window._employeeProfileDataCache = {
        key: cacheKey,
        ts: Date.now(),
        rows: window._employeeProfileBaseRows,
        events: window._employeeProfileYearEvents
    };

    return window._employeeProfileBaseRows;
};

window.employeeProfileHotelsByDate = (profile, rows) => {
    const norm = window.normalizeId;
    const keys = new Set([profile.id, profile.nombre, profile.id_interno, profile.uuid].filter(Boolean).map(norm));
    const hotels = new Map();
    (rows || []).forEach(row => {
        if (!keys.has(norm(row.empleado_id || row.empleadoId))) return;
        const date = String(row.fecha || '').slice(0, 10);
        const hotel = row.hotel_id || row.hotel;
        if (date && hotel) hotels.set(date, hotel);
    });
    return hotels;
};

window.buildEmployeeProfileModel = (empId, refISO) => {
    const _modelCacheKey = {
        empId: String(empId || ''),
        refISO: String(refISO || ''),
        selectedYear: window._employeeProfileYear || null,
        rowsRef: window._employeeProfileBaseRows || null,
        yearEventsRef: window._employeeProfileYearEvents || null,
        rev: window._previewCacheRevision || 0,
        restLen: (window._employeeRestAdjustmentLogs || []).length,
        empsLen: (window.empleadosGlobales || []).length,
        evActLen: (window.eventosActivos || []).length,
        evGlobLen: (window.eventosGlobales || []).length
    };
    const _mc = window._employeeProfileModelCache;
    if (_mc &&
        _mc.empId === _modelCacheKey.empId &&
        _mc.refISO === _modelCacheKey.refISO &&
        _mc.selectedYear === _modelCacheKey.selectedYear &&
        _mc.rowsRef === _modelCacheKey.rowsRef &&
        _mc.yearEventsRef === _modelCacheKey.yearEventsRef &&
        _mc.rev === _modelCacheKey.rev &&
        _mc.restLen === _modelCacheKey.restLen &&
        _mc.empsLen === _modelCacheKey.empsLen &&
        _mc.evActLen === _modelCacheKey.evActLen &&
        _mc.evGlobLen === _modelCacheKey.evGlobLen
    ) {
        return _mc.model;
    }

    const profile = (window.empleadosGlobales || []).find(e =>
        window.normalizeId(e.id) === window.normalizeId(empId) ||
        window.normalizeId(e.nombre) === window.normalizeId(empId)
    );
    if (!profile) return null;

    const hotelPrincipal = profile.hotel_id || profile.hotel || '';
    const identityKeys = window.getEmployeeIdentityKeys(profile);
    const emp = {
        ...profile,
        hotel: hotelPrincipal,
        hotel_id: hotelPrincipal,
        tipo: profile.tipo || profile.tipo_personal || profile.contrato || ''
    };

    const refDate = new Date(`${refISO}T12:00:00`);
    const startMonth = new Date(refDate.getFullYear(), refDate.getMonth(), 1);
    
    // Fusionar y deduplicar eventos activos, globales y la caché anual
    const rawEvents = [
        ...(window.eventosActivos || []),
        ...(window.eventosGlobales || []),
        ...(window._employeeProfileYearEvents || [])
    ];
    const eventsById = new Map();
    const rawEventsWithoutId = [];
    rawEvents.forEach(ev => {
        if (!ev) return;
        const id = ev.id || ev.evento_id;
        if (id !== null && id !== undefined && String(id).trim() !== '') {
            const key = String(id).trim();
            if (!eventsById.has(key)) {
                eventsById.set(key, ev);
            }
        } else {
            rawEventsWithoutId.push(ev);
        }
    });
    const eventos = [...Array.from(eventsById.values()), ...rawEventsWithoutId];
    let baseIndex = null;
    let profileBaseRowsFlat = [];
    const hotelsByDate = window.employeeProfileHotelsByDate(profile, window._employeeProfileBaseRows);
    const hotelForDate = date => hotelsByDate.get(date) || hotelPrincipal;
    const employeeKeys = new Set([
        window.normalizeId(profile.id),
        window.normalizeId(profile.nombre),
        window.normalizeId(profile.id_interno)
    ].filter(Boolean));

    if (Array.isArray(window._employeeProfileBaseRows) && window._employeeProfileBaseRows.length > 0 && window.buildIndices) {
        const empsLen = (window.empleadosGlobales || []).length;
        const idxCache = window._employeeProfileBaseIndexCache;
        if (idxCache && idxCache.rowsRef === window._employeeProfileBaseRows && idxCache.empsLen === empsLen) {
            profileBaseRowsFlat = idxCache.flatRows;
            baseIndex = idxCache.baseIndex;
        } else {
            profileBaseRowsFlat = window._employeeProfileBaseRows
                .map(row => ({
                    empleadoId: row.empleado_id || row.empleadoId || profile.id,
                    fecha: row.fecha,
                    turno: row.turno || null
                }));
            if (profileBaseRowsFlat.length > 0) {
                baseIndex = window.buildIndices(window.empleadosGlobales || [], [], profileBaseRowsFlat).baseIndex;
                window._employeeProfileBaseIndexCache = {
                    rowsRef: window._employeeProfileBaseRows,
                    empsLen,
                    flatRows: profileBaseRowsFlat,
                    baseIndex
                };
            }
        }
    }

    if (!baseIndex) {
        baseIndex = window._lastBaseIndex || window._baseIndex || null;
    }

    if (!baseIndex) {
        try {
            const excelSource = window._adminExcelEditableRows || window._adminExcelBaseOriginalRows || null;
            if (excelSource && window.buildIndices) {
                const baseRowsFlat = [];
                Object.values(excelSource).flat().forEach(sRow => {
                    const fechasSemana = window.getFechasSemana ? window.getFechasSemana(sRow.weekStart || sRow.week_start) : [];
                    (sRow.values || sRow.turnos || []).forEach((turno, idx) => {
                        const fecha = fechasSemana[idx];
                        if (fecha) baseRowsFlat.push({ empleadoId: sRow.empleadoId || sRow.displayName || profile.id, fecha, turno: turno || null });
                    });
                });
                if (baseRowsFlat.length > 0) {
                    profileBaseRowsFlat = baseRowsFlat;
                    baseIndex = window.buildIndices(window.empleadosGlobales || [], [], baseRowsFlat).baseIndex;
                }
            }
            if (!baseIndex && Array.isArray(window._lastRawTurnosBase) && window._lastRawTurnosBase.length > 0 && window.buildIndices) {
                const baseRowsFlat = window._lastRawTurnosBase
                    .map(row => ({
                        empleadoId: row.empleado_id || row.empleadoId || profile.id,
                        fecha: row.fecha,
                        turno: row.turno || null
                    }));
                if (baseRowsFlat.length > 0) {
                    profileBaseRowsFlat = baseRowsFlat;
                    baseIndex = window.buildIndices(window.empleadosGlobales || [], [], baseRowsFlat).baseIndex;
                }
            }
        } catch (e) {
            console.warn('[EMP PROFILE BASEINDEX]', e);
        }
    }

    const resolveId = window.normalizeId || ((raw) => String(raw || '').trim());
    if (baseIndex && profileBaseRowsFlat.length > 0) {
        const ausenciaSustitucionMap = new Map();
        const employees = window.empleadosGlobales || [];
        const canonical = (raw) => window.resolveEmployeeCanonicalId ? window.resolveEmployeeCanonicalId(raw, employees) : raw;
        const rowCanonical = (raw) => resolveId(canonical(raw));
        const rowByCanonicalKey = new Map();
        const rowByRawKey = new Map();
        profileBaseRowsFlat.forEach(row => {
            const rawKey = resolveId(row.empleadoId);
            if (rawKey && !rowByRawKey.has(rawKey)) rowByRawKey.set(rawKey, row);
            const canKey = rowCanonical(row.empleadoId);
            if (canKey && !rowByCanonicalKey.has(canKey)) rowByCanonicalKey.set(canKey, row);
        });

        eventos.forEach(ev => {
            const tipo = window.normalizeTipo ? window.normalizeTipo(ev.tipo) : String(ev.tipo || '').toUpperCase();
            if (!['VAC', 'BAJA', 'IT', 'PERM', 'PERMISO', 'FORMACION'].includes(tipo) && !window.isOtraAusencia?.(ev)) return;
            if ((window.normalizeEstado ? window.normalizeEstado(ev.estado) : String(ev.estado || '').toLowerCase()) === 'anulado') return;

            const sustitutoRaw = ev.empleado_destino_id || ev.sustituto_id || ev.sustituto || ev.payload?.empleado_destino_id || ev.payload?.sustituto_id || ev.payload?.sustituto || ev.payload?.sustituto_nombre;
            const titularRaw = ev.empleado_id || ev.payload?.empleado_id || ev.payload?.empleado;
            if (!sustitutoRaw || !titularRaw) return;

            const titularKey = rowCanonical(titularRaw);
            const titularRow = rowByCanonicalKey.get(titularKey) || rowByRawKey.get(resolveId(titularRaw));
            if (!titularRow) return;

            const fi = window.normalizeDate ? window.normalizeDate(ev.fecha_inicio) : String(ev.fecha_inicio || '').slice(0, 10);
            const ff = window.normalizeDate ? window.normalizeDate(ev.fecha_fin || ev.fecha_inicio) : String(ev.fecha_fin || ev.fecha_inicio || '').slice(0, 10);
            if (!fi || !ff) return;

            const substituteKeys = new Set([
                resolveId(sustitutoRaw),
                rowCanonical(sustitutoRaw)
            ].filter(Boolean));

            substituteKeys.forEach(normSust => {
                if (!ausenciaSustitucionMap.has(normSust)) ausenciaSustitucionMap.set(normSust, []);
                ausenciaSustitucionMap.get(normSust).push({
                    titularId: titularRow.empleadoId,
                    normTitular: resolveId(titularRow.empleadoId),
                    sustitutoRaw,
                    fi,
                    ff
                });
            });
        });

        if (ausenciaSustitucionMap.size > 0) {
            baseIndex.ausenciaSustitucionMap = ausenciaSustitucionMap;
        }
    }
    const calendario = [];
    let curr = new Date(startMonth);
    while (curr.getDay() !== 1) curr.setDate(curr.getDate() - 1);

    for (let i = 0; i < 42; i++) {
        const iso = window.isoDate(curr);
        const res = window.resolveEmployeeDay({
            empleado: profile,
            empleadoId: emp.id,
            hotel: hotelForDate(iso),
            fecha: iso,
            eventos,
            baseIndex,
            allEvents: eventos,
            resolveId: resolveId
        });
        calendario.push({
            fecha: iso,
            ...res,
            hotel: res.hotel || hotelForDate(iso),
            detalle: res,
            outsideMonth: curr.getMonth() !== refDate.getMonth()
        });
        curr.setDate(curr.getDate() + 1);
        if (i >= 34 && curr.getMonth() !== refDate.getMonth() && curr.getDay() === 1) break;
    }

    const eventosActivos = eventos.filter(ev => {
        const belongs = window.eventoPerteneceAEmpleado ? window.eventoPerteneceAEmpleado(ev, emp.id) : (ev.empleado_id === emp.id || ev.empleado_uuid === emp.uuid);
        const state = window.normalizeEstado ? window.normalizeEstado(ev.estado) : String(ev.estado || 'activo').toLowerCase();
        return belongs && state !== 'anulado';
    });
    const todayISO = window.isoDate(new Date());
    const groupedEvents = window.groupConsecutiveEvents ? window.groupConsecutiveEvents(eventosActivos) : eventosActivos;

    const baseYears = [
        new Date().getFullYear() - 1,
        new Date().getFullYear(),
        new Date().getFullYear() + 1,
        refDate.getFullYear()
    ];
    if (window._lastEmployeeProfileId === emp.id && window._employeeProfileYear) {
        baseYears.push(window._employeeProfileYear);
    }
    
    const availableYears = Array.from(new Set([
        ...baseYears,
        ...groupedEvents.flatMap(ev => {
            const startYear = Number(String(ev.fecha_inicio || '').slice(0, 4));
            const endYear = Number(String(ev.fecha_fin || ev.fecha_inicio || '').slice(0, 4));
            return [startYear, endYear].filter(Number.isFinite);
        })
    ])).sort((a, b) => a - b);

    let selectedYear = window._employeeProfileYear || refDate.getFullYear();
    if (!availableYears.includes(selectedYear)) {
        selectedYear = availableYears.includes(new Date().getFullYear()) ? new Date().getFullYear() : availableYears[availableYears.length - 1];
    }
    window._employeeProfileYear = selectedYear;

    const yearStartISO = `${selectedYear}-01-01`;
    const yearEndISO = `${selectedYear}-12-31`;
    const monthStartISO = window.isoDate(new Date(refDate.getFullYear(), refDate.getMonth(), 1));
    const monthEndISO = window.isoDate(new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0));
    const resolveProfileDay = (iso) => {
        const res = window.resolveEmployeeDay({
            empleado: profile,
            empleadoId: emp.id,
            hotel: hotelForDate(iso),
            fecha: iso,
            eventos,
            baseIndex,
            allEvents: eventos,
            resolveId: resolveId
        });
        return {
            fecha: iso,
            ...res,
            hotel: res.hotel || hotelForDate(iso),
            detalle: res
        };
    };
    const yearDays = [];
    for (let d = new Date(`${yearStartISO}T12:00:00`); window.isoDate(d) <= yearEndISO; d.setDate(d.getDate() + 1)) {
        yearDays.push(resolveProfileDay(window.isoDate(d)));
    }
    
    const yearGroupedEvents = groupedEvents.filter(ev => {
        const start = String(ev.fecha_inicio || '').slice(0, 10);
        const end = String(ev.fecha_fin || start || '').slice(0, 10);
        return start && end && start <= yearEndISO && end >= yearStartISO;
    });
    const periodGroupedEvents = groupedEvents.filter(ev => {
        const start = String(ev.fecha_inicio || '').slice(0, 10);
        const end = String(ev.fecha_fin || start || '').slice(0, 10);
        return start && end && start <= monthEndISO && end >= monthStartISO;
    });
    const isVacationEvent = ev => {
        if (!/VAC|VACACIONES/i.test(String(ev.tipo || ''))) return false;
        if (typeof window.isTitularOfAbsence === 'function') {
            return window.isTitularOfAbsence(ev, emp.id);
        }
        return false;
    };
    const dedupeVacationPeriods = (items) => {
        if (!items || items.length === 0) return [];
        const sorted = [...items].sort((a, b) => {
            const startA = String(a.fecha_inicio || '').slice(0, 10);
            const startB = String(b.fecha_inicio || '').slice(0, 10);
            return startA.localeCompare(startB);
        });

        const merged = [];
        let current = null;

        sorted.forEach(ev => {
            const start = String(ev.fecha_inicio || '').slice(0, 10);
            const end = String(ev.fecha_fin || ev.fecha_inicio || '').slice(0, 10);
            if (!start) return;

            if (!current) {
                current = { ...ev, fecha_inicio: start, fecha_fin: end };
                return;
            }

            const currentEnd = String(current.fecha_fin || current.fecha_inicio || '').slice(0, 10);
            
            const currEndDate = new Date(currentEnd + 'T12:00:00');
            const nextStartDate = new Date(start + 'T12:00:00');
            const diffDays = Math.round((nextStartDate - currEndDate) / 86400000);

            if (diffDays <= 1) { // Overlaps or is exactly adjacent (diffDays = 0 or 1)
                if (end > currentEnd) {
                    current.fecha_fin = end;
                }
            } else {
                merged.push(current);
                current = { ...ev, fecha_inicio: start, fecha_fin: end };
            }
        });

        if (current) merged.push(current);
        return merged;
    };
    const yearGroupedVacs = dedupeVacationPeriods(yearGroupedEvents.filter(isVacationEvent));
    const groupedVacs = dedupeVacationPeriods(periodGroupedEvents.filter(isVacationEvent));
    const isLeavePermissionEvent = ev => {
        if (!/BAJA|IT|PERM|PERMISO/i.test(String(ev.tipo || '')) && !window.isOtraAusencia?.(ev)) return false;
        if (typeof window.isTitularOfAbsence === 'function') {
            return window.isTitularOfAbsence(ev, emp.id);
        }
        return false;
    };
    const isSickLeaveEvent = ev => {
        if (!/BAJA|IT/i.test(String(ev.tipo || ''))) return false;
        if (typeof window.isTitularOfAbsence === 'function') {
            return window.isTitularOfAbsence(ev, emp.id);
        }
        return false;
    };

    const yearSickLeaveDates = new Set();
    const activeSickLeaves = yearGroupedEvents.filter(ev => isSickLeaveEvent(ev) || ev.tipo === 'INTERRUPCION_VAC');
    activeSickLeaves.forEach(ev => {
        const start = ev.fecha_inicio;
        const end = ev.fecha_fin || ev.fecha_inicio || start;
        if (!start) return;

        let currDate = new Date(`${start}T12:00:00`);
        const endDate = new Date(`${end}T12:00:00`);
        while (currDate <= endDate) {
            const dateStr = window.isoDate(currDate);
            const dateYear = Number(dateStr.slice(0, 4));
            if (dateYear === selectedYear) {
                yearSickLeaveDates.add(dateStr);
            }
            currDate.setDate(currDate.getDate() + 1);
        }
    });

    const usedVacationDays = new Set();
    const plannedVacationDays = new Set();
    const annualVacationDays = new Set();

    yearGroupedVacs.forEach(ev => {
        const start = ev.fecha_inicio;
        const end = ev.fecha_fin || ev.fecha_inicio || start;
        if (!start) return;

        let currDate = new Date(`${start}T12:00:00`);
        const endDate = new Date(`${end}T12:00:00`);
        while (currDate <= endDate) {
            const dateStr = window.isoDate(currDate);
            const dateYear = Number(dateStr.slice(0, 4));
            if (dateYear === refDate.getFullYear()) {
                if (!yearSickLeaveDates.has(dateStr)) {
                    annualVacationDays.add(dateStr);
                    if (dateStr <= todayISO) {
                        usedVacationDays.add(dateStr);
                    } else {
                        plannedVacationDays.add(dateStr);
                    }
                }
            }
            currDate.setDate(currDate.getDate() + 1);
        }
    });

    const usadas = usedVacationDays.size;
    const previstas = plannedVacationDays.size;
    const planificadasAnio = annualVacationDays.size;

    const ajuste = Number(emp.ajuste_vacaciones_dias || 0);
    const ajusteDescansos = Number(emp.ajuste_descansos_dias || 0);
    const restAdjustmentLogs = (window._employeeRestAdjustmentLogs || [])
        .filter(log => String(log.empleado_id || '') === String(emp.id || '') && Number(log.anio) === Number(selectedYear))
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    const derechoAnual = Number(emp.vacaciones_anuales || 44);
    const countVacationDaysForYear = (year) => {
        const yearKey = Number(year);
        if (!Number.isFinite(yearKey)) return 0;
        const sickDates = new Set();
        groupedEvents.filter(ev => isSickLeaveEvent(ev) || ev.tipo === 'INTERRUPCION_VAC').forEach(ev => {
            const start = ev.fecha_inicio;
            const end = ev.fecha_fin || ev.fecha_inicio || start;
            if (!start) return;

            let currDate = new Date(`${start}T12:00:00`);
            const endDate = new Date(`${end}T12:00:00`);
            while (currDate <= endDate) {
                const dateStr = window.isoDate(currDate);
                if (Number(dateStr.slice(0, 4)) === yearKey) sickDates.add(dateStr);
                currDate.setDate(currDate.getDate() + 1);
            }
        });

        const vacationDates = new Set();
        dedupeVacationPeriods(groupedEvents.filter(isVacationEvent)).forEach(ev => {
            const start = ev.fecha_inicio;
            const end = ev.fecha_fin || ev.fecha_inicio || start;
            if (!start) return;

            let currDate = new Date(`${start}T12:00:00`);
            const endDate = new Date(`${end}T12:00:00`);
            while (currDate <= endDate) {
                const dateStr = window.isoDate(currDate);
                if (Number(dateStr.slice(0, 4)) === yearKey && !sickDates.has(dateStr)) {
                    vacationDates.add(dateStr);
                }
                currDate.setDate(currDate.getDate() + 1);
            }
        });
        return vacationDates.size;
    };
    const previousYear = selectedYear - 1;
    const previousYearPlanned = countVacationDaysForYear(previousYear);
    const currentCalendarYear = new Date().getFullYear();
    const shouldCarryPreviousYear = selectedYear > currentCalendarYear || previousYearPlanned > 0;
    const arrastreVacaciones = shouldCarryPreviousYear ? derechoAnual + ajuste - previousYearPlanned : 0;
    const pendientePlanificar = derechoAnual + ajuste + arrastreVacaciones - planificadasAnio;
    const hoy = calendario.find(d => d.fecha === todayISO) || calendario[0] || null;
    const hotelActual = hoy?.detalle?.hotel || hoy?.hotel || hotelPrincipal || '-';
    const structuralType = window.getEmployeeStructuralType ? window.getEmployeeStructuralType(profile) : (profile.tipo || 'fijo');
    const isReducedSupport = ['apoyo', 'ocasional'].includes(structuralType);
    const typeMeta = window.employeeProfileTypeMeta(structuralType);
    const laborStatus = window.employeeProfileLaborStatusMeta(profile);
    const monthDays = calendario.filter(d => !d.outsideMonth);
    const activeTodayEvents = eventosActivos.filter(ev => {
        const start = String(ev.fecha_inicio || '').slice(0, 10);
        const end = String(ev.fecha_fin || start || '').slice(0, 10);
        return start && start <= todayISO && todayISO <= end;
    });
    const explicitRefuerzoEvents = periodGroupedEvents.filter(ev => window.isExplicitRefuerzoEvent(ev));
    const substitutionKey = (ev) => {
        const employees = window.empleadosGlobales || [];
        const tipo = window.normalizeTipo ? window.normalizeTipo(ev.tipo) : String(ev.tipo || '').toUpperCase();
        const titular = window.resolveEmployeeCanonicalId(ev.empleado_id || ev.payload?.empleado_id || ev.payload?.empleado || '', employees);
        const sustituto = window.resolveEmployeeCanonicalId(ev.empleado_destino_id || ev.sustituto_id || ev.sustituto || ev.payload?.empleado_destino_id || ev.payload?.sustituto_id || ev.payload?.sustituto || ev.payload?.sustituto_nombre || '', employees);
        return [tipo, window.normalizeId(titular), window.normalizeId(sustituto)].join('|');
    };
    const substituteRawId = (ev) => ev.empleado_destino_id || ev.sustituto_id || ev.sustituto || ev.payload?.empleado_destino_id || ev.payload?.sustituto_id || ev.payload?.sustituto || ev.payload?.sustituto_nombre || '';
    const findEmployeeProfileByRawId = (rawId) => {
        const employees = window.empleadosGlobales || [];
        const canonical = window.resolveEmployeeCanonicalId(rawId, employees);
        const rawKey = window.normalizeId(rawId);
        const canonicalKey = window.normalizeId(canonical);
        return employees.find(e => [
            e?.id,
            e?.nombre,
            e?.id_interno,
            e?.uuid,
            e?.legacy_id
        ].map(v => window.normalizeId(v)).filter(Boolean).some(key => key === rawKey || key === canonicalKey)) || null;
    };
    const employeeIsActiveForPeriod = (profile, start, end) => {
        if (!profile || !start || !end) return false;
        const alta = String(profile.fecha_alta || profile.fechaAlta || '').slice(0, 10);
        if (alta && alta > end) return false;
        if (window.TurnosRules?.isEmployeeTerminated) {
            if (window.TurnosRules.isEmployeeTerminated(profile, start)) return false;
            if (window.TurnosRules.isEmployeeTerminated(profile, end)) return false;
        } else if (profile.activo === false) {
            return false;
        }
        return true;
    };
    const substitutionHasActiveSubstitute = (ev) => {
        const start = String(ev.fecha_inicio || '').slice(0, 10);
        const end = String(ev.fecha_fin || ev.fecha_inicio || '').slice(0, 10);
        const subProfile = findEmployeeProfileByRawId(substituteRawId(ev));
        return employeeIsActiveForPeriod(subProfile, start, end);
    };
    const mergeSubstitutionPeriods = (items) => {
        const groups = new Map();
        (items || []).forEach(ev => {
            const key = substitutionKey(ev);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(ev);
        });
        const merged = [];
        groups.forEach(list => {
            const sorted = list.slice().sort((a, b) => String(a.fecha_inicio || '').localeCompare(String(b.fecha_inicio || '')));
            let current = null;
            sorted.forEach(ev => {
                const start = String(ev.fecha_inicio || '').slice(0, 10);
                const end = String(ev.fecha_fin || ev.fecha_inicio || '').slice(0, 10);
                if (!start) return;
                if (!current) {
                    current = { ...ev, fecha_inicio: start, fecha_fin: end };
                    return;
                }
                const currentEnd = String(current.fecha_fin || current.fecha_inicio || '').slice(0, 10);
                const nextStart = new Date(`${start}T12:00:00`);
                const currentEndDate = new Date(`${currentEnd}T12:00:00`);
                const diffDays = Math.round((nextStart - currentEndDate) / 86400000);
                if (diffDays <= 1) {
                    if (end > currentEnd) current.fecha_fin = end;
                } else {
                    merged.push(current);
                    current = { ...ev, fecha_inicio: start, fecha_fin: end };
                }
            });
            if (current) merged.push(current);
        });
        return merged.sort((a, b) => String(a.fecha_inicio || '').localeCompare(String(b.fecha_inicio || '')));
    };
    const substitutionsReceived = mergeSubstitutionPeriods(yearGroupedEvents.filter(ev => {
        const tipo = String(ev.tipo || '').toUpperCase();
        return (['VAC', 'BAJA', 'IT', 'PERM', 'PERMISO', 'FORMACION', 'INTERRUPCION_VAC'].includes(window.normalizeTipo ? window.normalizeTipo(ev.tipo) : tipo) || /SUSTITUCION|COBERTURA/i.test(tipo))
            && window.eventHasEmployeeIdentity(ev, identityKeys)
            && window.employeeProfileHasSubstitute(ev)
            && substitutionHasActiveSubstitute(ev);
    }));
    const substitutionsDone = mergeSubstitutionPeriods(yearGroupedEvents.filter(ev => {
        const tipo = String(ev.tipo || '').toUpperCase();
        return (['VAC', 'BAJA', 'IT', 'PERM', 'PERMISO', 'FORMACION', 'INTERRUPCION_VAC'].includes(window.normalizeTipo ? window.normalizeTipo(ev.tipo) : tipo) || /SUSTITUCION|COBERTURA/i.test(tipo))
            && window.eventHasDestinationIdentity(ev, identityKeys)
            && substitutionHasActiveSubstitute(ev);
    }));
    const leavePermissionEvents = periodGroupedEvents.filter(isLeavePermissionEvent);
    const yearLeavePermissionEvents = yearGroupedEvents.filter(isLeavePermissionEvent);
    const periodCambioEvents = periodGroupedEvents.filter(ev => /CAMBIO|INTERCAMBIO/.test(String(ev.tipo || '').toUpperCase()));
    const cambioEvents = yearGroupedEvents
        .filter(ev => /CAMBIO|INTERCAMBIO/.test(String(ev.tipo || '').toUpperCase()))
        .sort((a, b) => String(a.fecha_inicio || '').localeCompare(String(b.fecha_inicio || '')));
    const changeRequestedByProfile = (ev) => {
        const explicitRequester = ev?.payload?.solicitante || ev?.payload?.solicitado_por || ev?.solicitante || '';
        if (explicitRequester) {
            const canonicalRequester = window.resolveEmployeeCanonicalId(explicitRequester, window.empleadosGlobales || []);
            return identityKeys.has(window.normalizeId(canonicalRequester)) || identityKeys.has(window.normalizeId(explicitRequester));
        }
        return window.eventHasEmployeeIdentity(ev, identityKeys);
    };
    const eventDatesInSelectedYear = (ev) => {
        const start = String(ev.fecha_inicio || '').slice(0, 10);
        const end = String(ev.fecha_fin || start || '').slice(0, 10);
        const clippedStart = start < yearStartISO ? yearStartISO : start;
        const clippedEnd = end > yearEndISO ? yearEndISO : end;
        if (!clippedStart || !clippedEnd || clippedEnd < clippedStart) return [];
        const dates = [];
        const curr = new Date(`${clippedStart}T12:00:00`);
        const last = new Date(`${clippedEnd}T12:00:00`);
        while (curr <= last) {
            dates.push(window.isoDate(curr));
            curr.setDate(curr.getDate() + 1);
        }
        return dates;
    };
    const changeDateSets = { total: new Set(), requestedByEmployee: new Set(), requestedByOthers: new Set() };
    cambioEvents.forEach(ev => {
        const targetSet = changeRequestedByProfile(ev) ? changeDateSets.requestedByEmployee : changeDateSets.requestedByOthers;
        eventDatesInSelectedYear(ev).forEach(date => {
            changeDateSets.total.add(date);
            targetSet.add(date);
        });
    });
    const changeOtherOnlyDates = new Set(
        [...changeDateSets.total].filter(date => !changeDateSets.requestedByEmployee.has(date))
    );
    const changeSummary = {
        total: changeDateSets.total.size,
        requestedByEmployee: changeDateSets.requestedByEmployee.size,
        requestedByOthers: changeOtherOnlyDates.size,
        eventTotal: cambioEvents.length
    };
    const configuredRole = window.employeeConfiguredRole ? window.employeeConfiguredRole(profile) : 'titular';
    const roleToday = activeTodayEvents.some(ev => window.isExplicitRefuerzoEvent(ev))
        ? 'refuerzo'
        : substitutionsDone.some(ev => {
            const start = String(ev.fecha_inicio || '').slice(0, 10);
            const end = String(ev.fecha_fin || start || '').slice(0, 10);
            return start <= todayISO && todayISO <= end;
        })
            ? 'sustituto'
            : activeTodayEvents.some(ev => isVacationEvent(ev) || isLeavePermissionEvent(ev))
                ? 'ausente'
                : configuredRole;
    const activeIncident = activeTodayEvents.find(ev => {
        const tipo = String(ev.tipo || '');
        if (/VAC/i.test(tipo)) return isVacationEvent(ev);
        if (/BAJA|IT|PERM/i.test(tipo)) return isLeavePermissionEvent(ev);
        return /REFUERZO|SUSTITUCION|COBERTURA|CAMBIO|INTERCAMBIO/i.test(tipo);
    }) || null;
    const futureWorkingDays = monthDays.filter(day => day.fecha > todayISO && ['M', 'T', 'N'].includes(window.employeeProfileShiftCodeMeta(day.turno || day.detalle?.turno).code));
    const nextShiftDay = futureWorkingDays[0] || null;
    const futureAssignedDays = monthDays.filter(day => day.fecha > todayISO && window.employeeProfileShiftCodeMeta(day.turnoBase || day.detalle?.turnoBase).code !== '—');
    const kpiDays = yearDays;
    const turnosBase = kpiDays.filter(day => ['M', 'T', 'N', 'D', 'TP'].includes(window.employeeProfileShiftCodeMeta(day.turnoBase || day.detalle?.turnoBase).code));
    const workedDays = kpiDays.filter(day => ['M', 'T', 'N', 'TP'].includes(window.employeeProfileShiftCodeMeta(day.turno || day.detalle?.turno).code));
    const morningDays = workedDays.filter(day => window.employeeProfileShiftCodeMeta(day.turno || day.detalle?.turno).code === 'M').length;
    const tardeDays = workedDays.filter(day => window.employeeProfileShiftCodeMeta(day.turno || day.detalle?.turno).code === 'T').length;
    const nightDays = workedDays.filter(day => (window.employeeProfileShiftCodeMeta(day.turno || day.detalle?.turno).code === 'N' || window.employeeProfileShiftCodeMeta(day.turno || day.detalle?.turno).isNight)).length;
    const restDays = kpiDays.filter(day => window.employeeProfileShiftCodeMeta(day.turno || day.detalle?.turno).code === 'D').length;
    const buildWeeklyRestBalance = (days) => {
        const byWeek = new Map();
        (days || []).forEach(day => {
            const fecha = String(day.fecha || '').slice(0, 10);
            if (!fecha) return;
            const weekStartDate = window.getMonday ? window.getMonday(new Date(`${fecha}T12:00:00`)) : new Date(`${fecha}T12:00:00`);
            const weekStart = typeof weekStartDate === 'string' ? weekStartDate.slice(0, 10) : window.isoDate(weekStartDate);
            if (!weekStart) return;
            if (!byWeek.has(weekStart)) byWeek.set(weekStart, []);
            byWeek.get(weekStart).push(day);
        });

        const incidencias = [];
        let weeksCount = 0;
        let restsCount = 0;
        const operationalCodes = ['M', 'T', 'N', 'TP', 'D'];
        const isVacationDay = (day) => {
            const incRaw = typeof day.incidencia === 'string'
                ? day.incidencia
                : (day.incidencia?.tipo || day.detalle?.incidencia?.tipo || day.detalle?.incidencia || '');
            const incCode = window.normalizeTipo ? window.normalizeTipo(incRaw) : String(incRaw || '').toUpperCase();
            if (incCode === 'VAC') return true;
            const finalCode = window.employeeProfileShiftCodeMeta(day.turno || day.detalle?.turno).code;
            if (finalCode === 'VAC') return true;
            const label = window.employeeShiftLabel ? window.employeeShiftLabel(day) : '';
            return /VACACIONES/i.test(String(label || ''));
        };
        const isDateCoveredByVacationPeriod = (fecha) => {
            const iso = String(fecha || '').slice(0, 10);
            if (!iso) return false;
            return (yearGroupedVacs || []).some(ev => {
                const start = String(ev.fecha_inicio || '').slice(0, 10);
                const end = String(ev.fecha_fin || ev.fecha_inicio || '').slice(0, 10);
                return start && end && start <= iso && iso <= end;
            });
        };
        const isVacationCoveredDay = (day) => isVacationDay(day) || isDateCoveredByVacationPeriod(day.fecha);
        const isDateCoveredByLeavePeriod = (fecha) => {
            const iso = String(fecha || '').slice(0, 10);
            if (!iso) return false;
            return (yearLeavePermissionEvents || []).some(ev => {
                const start = String(ev.fecha_inicio || '').slice(0, 10);
                const end = String(ev.fecha_fin || ev.fecha_inicio || '').slice(0, 10);
                return start && end && start <= iso && iso <= end;
            });
        };
        const isLeaveCoveredDay = (day) => {
            const incRaw = typeof day.incidencia === 'string'
                ? day.incidencia
                : (day.incidencia?.tipo || day.detalle?.incidencia?.tipo || day.detalle?.incidencia || '');
            const incCode = window.normalizeTipo ? window.normalizeTipo(incRaw) : String(incRaw || '').toUpperCase();
            return /BAJA|IT|PERM|PERMISO/.test(incCode) || isDateCoveredByLeavePeriod(day.fecha);
        };
        const workedCodesForRestRule = ['M', 'T', 'N', 'TP'];

        Array.from(byWeek.entries()).sort((a, b) => a[0].localeCompare(b[0])).forEach(([weekStart, weekDays]) => {
            const ordered = weekDays.slice().sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')));
            if (ordered.length < 7) return;
            if (ordered.every(isVacationCoveredDay)) return;

            const relevantDays = ordered.filter(day => {
                const baseCode = window.employeeProfileShiftCodeMeta(day.turnoBase || day.detalle?.turnoBase).code;
                const finalCode = window.employeeProfileShiftCodeMeta(day.turno || day.detalle?.turno).code;
                return operationalCodes.includes(baseCode) || operationalCodes.includes(finalCode) || Boolean(day.incidencia);
            });
            if (relevantDays.length === 0) return;

            const workedCount = ordered.filter(day => {
                if (isVacationCoveredDay(day) || isLeaveCoveredDay(day)) return false;
                const finalCode = window.employeeProfileShiftCodeMeta(day.turno || day.detalle?.turno).code;
                return workedCodesForRestRule.includes(finalCode);
            }).length;
            const expectedRests = workedCount >= 5 ? 2 : 0;
            if (expectedRests === 0) return;

            const restDates = ordered
                .filter(day => {
                    if (isVacationCoveredDay(day) || isLeaveCoveredDay(day)) return false;
                    return window.employeeProfileShiftCodeMeta(day.turno || day.detalle?.turno).code === 'D';
                })
                .map(day => day.fecha);
            const restCount = restDates.length;
            const weekEndDate = new Date(`${weekStart}T12:00:00`);
            weekEndDate.setDate(weekEndDate.getDate() + 6);
            const weekEnd = window.isoDate(weekEndDate);
            weeksCount += 1;
            restsCount += restCount;

            if (restCount < expectedRests) {
                const missing = expectedRests - restCount;
                incidencias.push({
                    fecha: weekEnd,
                    weekStart,
                    weekEnd,
                    restCount,
                    workedCount,
                    expectedRests,
                    delta: missing,
                    tipo: 'DESCANSO_PENDIENTE',
                    label: `+${missing} dia${missing === 1 ? '' : 's'} pendiente${missing === 1 ? '' : 's'} de descanso`
                });
            } else if (restCount > expectedRests) {
                restDates.slice(expectedRests).forEach(fecha => {
                    incidencias.push({
                        fecha,
                        weekStart,
                        weekEnd,
                        restCount,
                        workedCount,
                        expectedRests,
                        delta: -1,
                        tipo: 'EXCESO_DESCANSO',
                        label: '-1 dia de descanso'
                    });
                });
            }
        });

        const esperados = weeksCount * 2;
        return {
            esperados,
            reales: restsCount,
            diferencia: restsCount - esperados,
            pendiente: esperados - restsCount,
            incidencias
        };
    };
    const weeklyRestBalanceRaw = isReducedSupport
        ? { esperados: 0, reales: 0, diferencia: 0, pendiente: 0, incidencias: [] }
        : buildWeeklyRestBalance(kpiDays);
    const weeklyRestBalance = {
        ...weeklyRestBalanceRaw,
        ajusteManual: isReducedSupport ? 0 : ajusteDescansos,
        pendienteBase: weeklyRestBalanceRaw.pendiente || 0,
        pendiente: isReducedSupport ? 0 : (weeklyRestBalanceRaw.pendiente || 0) + ajusteDescansos,
        diferencia: isReducedSupport ? 0 : (weeklyRestBalanceRaw.diferencia || 0) - ajusteDescansos
    };
    const descansos = weeklyRestBalance;
    const countEventDaysInSelectedYear = (items) => {
        const dates = new Set();
        (items || []).forEach(ev => {
            const start = String(ev.fecha_inicio || '').slice(0, 10);
            const end = String(ev.fecha_fin || start || '').slice(0, 10);
            const clippedStart = start < yearStartISO ? yearStartISO : start;
            const clippedEnd = end > yearEndISO ? yearEndISO : end;
            if (!clippedStart || !clippedEnd || clippedEnd < clippedStart) return;
            const currDate = new Date(`${clippedStart}T12:00:00`);
            const endDate = new Date(`${clippedEnd}T12:00:00`);
            while (currDate <= endDate) {
                dates.add(window.isoDate(currDate));
                currDate.setDate(currDate.getDate() + 1);
            }
        });
        return dates.size;
    };
    const countEventDaysByTypeInSelectedYear = (items, matcher) => {
        const dates = new Set();
        (items || []).forEach(ev => {
            const tipo = window.normalizeTipo ? window.normalizeTipo(ev.tipo) : String(ev.tipo || '').toUpperCase();
            if (!matcher(tipo, ev)) return;
            const start = String(ev.fecha_inicio || '').slice(0, 10);
            const end = String(ev.fecha_fin || start || '').slice(0, 10);
            const clippedStart = start < yearStartISO ? yearStartISO : start;
            const clippedEnd = end > yearEndISO ? yearEndISO : end;
            if (!clippedStart || !clippedEnd || clippedEnd < clippedStart) return;
            const currDate = new Date(`${clippedStart}T12:00:00`);
            const endDate = new Date(`${clippedEnd}T12:00:00`);
            while (currDate <= endDate) {
                dates.add(window.isoDate(currDate));
                currDate.setDate(currDate.getDate() + 1);
            }
        });
        return dates.size;
    };
    const changeDays = kpiDays.filter(day => day.cambio).length;
    const unresolvedBaseDayList = yearDays.filter(day => {
        const baseRaw = day.turnoBase || day.detalle?.turnoBase || '';
        const finalRaw = day.turno || day.detalle?.turno || '';
        const baseCode = window.employeeProfileShiftCodeMeta(baseRaw).code;
        const finalCode = window.employeeProfileShiftCodeMeta(finalRaw).code;
        const incRaw = typeof day.incidencia === 'string' ? day.incidencia : (day.incidencia?.tipo || day.detalle?.incidencia?.tipo || day.detalle?.incidencia || '');
        const incCode = window.normalizeTipo ? window.normalizeTipo(incRaw) : String(incRaw || '').toUpperCase();
        const resolvedLabel = window.employeeShiftLabel ? window.employeeShiftLabel(day) : '';
        const justifiedByAbsence = ['VAC', 'BAJA', 'IT', 'PERM', 'PERMISO', 'FORMACION'].includes(incCode)
            || /VACACIONES|BAJA|PERMISO|FORMACION/i.test(String(resolvedLabel || ''));
        const pendingHaystack = [
            baseRaw,
            finalRaw,
            resolvedLabel,
            day.detalle?.sourceReason,
            day.detalle?.origen,
            day.detalle?.estado
        ].map(value => String(value || '')).join(' ');
        const isExplicitPending = /PENDIENTE/i.test(pendingHaystack);
        const isEmptyFinal = !String(finalRaw || '').trim()
            || /^(?:-|\u2014|\u00e2\u20ac\u201d|\u00c3\u00a2)/.test(String(finalCode || ''));
        const hasBaseShift = ['M', 'T', 'N', 'D'].includes(baseCode);
        return !justifiedByAbsence && ((hasBaseShift && isEmptyFinal) || isExplicitPending);
    });
    const unresolvedBaseDays = unresolvedBaseDayList.length;
    const rawTypeField = profile.tipo_personal || profile.tipo || profile.contrato || profile.tipo_trabajador || '';
    const annualVacPlanned = annualVacationDays.size;
    const vacDays = annualVacPlanned;
    const bajaPermDays = countEventDaysInSelectedYear(yearLeavePermissionEvents);
    const bajaItDays = countEventDaysByTypeInSelectedYear(yearLeavePermissionEvents, tipo => /BAJA|IT/.test(tipo));
    const permisoDays = countEventDaysByTypeInSelectedYear(yearLeavePermissionEvents, tipo => /PERM/.test(tipo));
    const annualChanges = changeSummary.total;
    const annualRefuerzos = yearGroupedEvents.filter(ev => window.isExplicitRefuerzoEvent(ev)).length;
    const annualBajas = yearGroupedEvents.filter(ev => /BAJA|IT|PERM|PERMISO/.test(String(ev.tipo || '').toUpperCase())).length;
    const annualSubDone = yearGroupedEvents.filter(ev => {
        const tipo = String(ev.tipo || '').toUpperCase();
        return (['VAC', 'BAJA', 'IT', 'PERM', 'PERMISO', 'FORMACION'].includes(window.normalizeTipo ? window.normalizeTipo(ev.tipo) : tipo) || /SUSTITUCION|COBERTURA/i.test(tipo))
            && window.eventHasDestinationIdentity(ev, identityKeys);
    }).length;
    const annualSubRecv = yearGroupedEvents.filter(ev => {
        const tipo = String(ev.tipo || '').toUpperCase();
        return (['VAC', 'BAJA', 'IT', 'PERM', 'PERMISO', 'FORMACION'].includes(window.normalizeTipo ? window.normalizeTipo(ev.tipo) : tipo) || /SUSTITUCION|COBERTURA/i.test(tipo))
            && window.eventHasEmployeeIdentity(ev, identityKeys)
            && (ev.empleado_destino_id || ev.sustituto_id || ev.payload?.sustituto_id || ev.payload?.sustituto);
    }).length;
    const pendingApplies = !isReducedSupport && (
        structuralType === 'fijo'
        || (structuralType === 'temporada' && futureAssignedDays.length > 0)
        || structuralType === 'placeholder'
    );
    const pendingDays = pendingApplies ? unresolvedBaseDays : 0;
    const suspiciousDuplicates = periodGroupedEvents.reduce((acc, ev) => {
        const key = `${ev.fecha_inicio}_${ev.fecha_fin || ev.fecha_inicio}_${window.normalizeTipo ? window.normalizeTipo(ev.tipo) : ev.tipo}_${ev.empleado_destino_id || ev.sustituto_id || ''}`;
        acc[key] = (acc[key] || 0) + 1;
        return acc;
    }, {});
    const alerts = [];
    if (!rawTypeField) alerts.push({ level: 'warn', text: 'Empleado sin tipo informado' });
    if (!profile.id_interno) alerts.push({ level: 'warn', text: 'Empleado sin ID interno' });
    if (laborStatus.cls === 'inactivo' && futureAssignedDays.length > 0) alerts.push({ level: 'danger', text: 'Empleado inactivo con turnos futuros' });
    if (['apoyo', 'ocasional'].includes(structuralType) && /refuerzo/.test(window.employeeNorm(rawTypeField))) alerts.push({ level: 'warn', text: 'Apoyo/Ocasional marcado erróneamente como refuerzo' });
    if (groupedEvents.some(ev => ['VAC', 'BAJA', 'IT', 'PERM', 'PERMISO', 'FORMACION'].includes(window.normalizeTipo ? window.normalizeTipo(ev.tipo) : String(ev.tipo || '').toUpperCase()) && !(ev.empleado_destino_id || ev.sustituto_id || ev.payload?.sustituto_id || ev.payload?.sustituto))) {
        alerts.push({ level: 'warn', text: 'Evento sin sustituto' });
    }
    if (periodCambioEvents.some(ev => !monthDays.some(day => day.cambio && day.fecha >= String(ev.fecha_inicio || '').slice(0, 10) && day.fecha <= String(ev.fecha_fin || ev.fecha_inicio || '').slice(0, 10)))) {
        alerts.push({ level: 'warn', text: 'Cambio de turno sin turno resultante visible' });
    }
    if (Object.values(suspiciousDuplicates).some(count => count > 1)) alerts.push({ level: 'warn', text: 'Duplicidad sospechosa en eventos del periodo' });
    if (structuralType === 'placeholder') alerts.push({ level: 'danger', text: 'Placeholder en uso operativo' });
    if (weeklyRestBalance.incidencias.length > 0) {
        const pendingRestCount = weeklyRestBalance.incidencias
            .filter(item => item.delta > 0)
            .reduce((acc, item) => acc + Number(item.delta || 0), 0);
        const extraRestCount = weeklyRestBalance.incidencias
            .filter(item => item.delta < 0)
            .reduce((acc, item) => acc + Math.abs(Number(item.delta || 0)), 0);
        const parts = [];
        if (pendingRestCount) parts.push(`${pendingRestCount} descanso${pendingRestCount === 1 ? '' : 's'} pendiente${pendingRestCount === 1 ? '' : 's'}`);
        if (extraRestCount) parts.push(`${extraRestCount} descanso${extraRestCount === 1 ? '' : 's'} de mas`);
        alerts.push({ level: pendingRestCount ? 'danger' : 'warn', text: `Balance semanal de descansos: ${parts.join(' y ')}` });
    }
    const resumenGlobal = {
        ausencias: periodGroupedEvents.filter(ev => /VAC|BAJA|PERM|IT/i.test(String(ev.tipo || ''))).length,
        bajas: periodGroupedEvents.filter(ev => /BAJA|IT/i.test(String(ev.tipo || ''))).length,
        cambios: periodGroupedEvents.filter(ev => /CAMBIO|INTERCAMBIO|REFUERZO|CT/i.test(String(ev.tipo || ''))).length,
        descansoPendiente: isReducedSupport ? 0 : (descansos.pendiente ?? ((descansos.esperados || 0) - (descansos.reales || 0))),
        descansosReales: descansos.reales || 0,
        descansosEsperados: descansos.esperados || 0,
        proximosEventos: periodGroupedEvents.filter(ev => (ev.fecha_fin || ev.fecha_inicio) >= todayISO).length
    };

    const model = {
        emp,
        sickLeaveDates: yearSickLeaveDates,
        hoy,
        hotelActual,
        calendario,
        eventosActivos,
        groupedEvents,
        yearGroupedEvents,
        yearGroupedVacs,
        yearLeavePermissionEvents,
        availableYears,
        periodGroupedEvents,
        groupedVacs,
        restAdjustmentLogs,
        descansos,
        weeklyRestBalance,
        resumenGlobal,
        structuralType,
        typeMeta,
        laborStatus,
        currentRole: roleToday,
        currentRoleMeta: window.employeeProfileRoleMeta(roleToday),
        incidenciaActiva: activeIncident,
        proximoTurno: nextShiftDay,
        activeTodayEvents,
        substitutionsDone,
        substitutionsReceived,
        explicitRefuerzoEvents,
        leavePermissionEvents,
        cambioEvents,
        changeSummary,
        alerts,
        pendingPolicy: {
            applies: pendingApplies,
            structuralType,
            days: pendingDays,
            dayList: pendingApplies ? unresolvedBaseDayList : []
        },
        periodKpis: {
            turnosBase: turnosBase.length,
            turnosTrabajados: workedDays.length,
            mananas: morningDays,
            tardes: tardeDays,
            noches: nightDays,
            descansos: restDays,
            vacaciones: vacDays,
            bajaIt: bajaItDays,
            permisos: permisoDays,
            bajasPermisos: bajaPermDays,
            cambiosTurno: changeSummary.total || changeDays,
            sustitucionesRealizadas: substitutionsDone.length,
            sustitucionesRecibidas: substitutionsReceived.length,
            refuerzosExplicitos: annualRefuerzos,
            diasPendiente: pendingDays
        },
        annualKpis: {
            vacacionesPlanificadas: annualVacPlanned,
            bajasPermisos: annualBajas,
            cambiosTurno: annualChanges,
            sustitucionesRealizadas: annualSubDone,
            sustitucionesRecibidas: annualSubRecv,
            refuerzosExplicitos: annualRefuerzos
        },
        vacaciones: {
            applies: !isReducedSupport,
            saldo: isReducedSupport ? 0 : ajuste,
            arrastre: isReducedSupport ? 0 : arrastreVacaciones,
            arrastreAnio: previousYear,
            disponible: isReducedSupport ? 0 : derechoAnual + ajuste + arrastreVacaciones,
            usadas: isReducedSupport ? 0 : usadas,
            previstas: isReducedSupport ? 0 : previstas,
            neto: isReducedSupport ? 0 : pendientePlanificar,
            derechoAnual: isReducedSupport ? 0 : derechoAnual,
            planificadas: isReducedSupport ? 0 : planificadasAnio
        },
        resumen30d: {
            cambios: (window._lastStats?.[emp.nombre || emp.id]?.cambios || 0)
        }
    };
    window._employeeProfileModelCache = { ..._modelCacheKey, model };
    return model;
};
window.nextEmployeeInternalId = () => {
    const max = (window.empleadosGlobales || []).reduce((acc, emp) => {
        const raw = String(emp.id_interno || emp.id || '');
        const match = raw.match(/^EMP-(\d+)$/i);
        return match ? Math.max(acc, Number(match[1] || 0)) : acc;
    }, 0);
    return `EMP-${String(max + 1).padStart(4, '0')}`;
};

window.syncNewEmployeeHotelAssignments = () => {
    const hotel = document.getElementById('new-emp-hotel')?.value || '';
    document.querySelectorAll('input[name="new-emp-hoteles"]').forEach(input => {
        if (input.value === hotel) input.checked = true;
    });
};

window.openNewEmployeeDrawer = () => {
    const drawer = $('#empDrawer');
    const body = $('#drawerBody');
    const drawerHeader = drawer?.querySelector('.drawer-header');
    if (!drawer || !body) return;
    const nextId = window.nextEmployeeInternalId ? window.nextEmployeeInternalId() : 'EMP-0001';
    drawer.classList.add('open');
    if (drawerHeader) {
        drawerHeader.innerHTML = `
            <div class="emp-drawer-topbar" style="display:flex; align-items:center; justify-content:space-between; gap:16px; padding:18px 28px 12px;">
                <h3 id="drawerTitle" style="margin:0; font-size:0.98rem; font-weight:800; color:var(--text);">Nuevo empleado</h3>
                <button class="btn-close-drawer" onclick="window.closeEmpDrawer()" aria-label="Cerrar" style="margin-left:auto;">&times;</button>
            </div>
        `;
    }
    body.innerHTML = `
        <div class="employee-profile-container" style="padding:10px;">
            <section class="emp-card glass emp-edit-card" style="padding:20px; border-radius:18px; border:1px solid var(--border);">
                <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:16px; margin-bottom:16px;">
                    <div>
                        <h3 style="margin:0; font-size:0.95rem; font-weight:900; color:var(--text);">Ficha inteligente</h3>
                        <div style="margin-top:4px; font-size:0.74rem; color:var(--text-dim); font-weight:700;">El ID interno se genera autom&aacute;ticamente y queda bloqueado para mantener la integridad.</div>
                    </div>
                    <span class="emp-id-lock"><i class="fas fa-lock"></i> ${escapeHtml(nextId)}</span>
                </div>
                <form class="emp-edit-form" onsubmit="window.saveNewEmployeeInline(event)">
                    <label><span>ID interno</span><input id="new-emp-id-interno" type="text" value="${escapeHtml(nextId)}" disabled><small>No editable</small></label>
                    <label><span>ID t&eacute;cnico</span><input id="new-emp-id" type="text" value="${escapeHtml(nextId)}" disabled><small>Clave de sistema</small></label>
                    <label><span>Nombre</span><input id="new-emp-nombre" type="text" required placeholder="Nombre y apellidos"></label>
                    <label><span>Puesto</span><input id="new-emp-puesto" type="text" placeholder="Recepcionista, Direcci&oacute;n..."></label>
                    <label><span>Hotel principal</span><select id="new-emp-hotel" required onchange="window.syncNewEmployeeHotelAssignments?.()">
                        <option value="">Seleccionar</option>
                        <option value="Cumbria Spa&Hotel">Cumbria Spa&Hotel</option>
                        <option value="Sercotel Guadiana">Sercotel Guadiana</option>
                    </select></label>
                    <label><span>Tipo</span><select id="new-emp-tipo" onchange="window.toggleEmployeeSupportFields?.(this.value)">
                        <option value="fijo">Fijo</option>
                        <option value="apoyo">Apoyo</option>
                        <option value="ocasional">Ocasional</option>
                        <option value="sustituto">Sustituto</option>
                    </select></label>
                    <label class="emp-role-field"><span>Rol</span><select id="new-emp-rol">
                        ${window.employeeRoleOptionsHTML('titular')}
                    </select><small>Define su funci&oacute;n base en la configuraci&oacute;n.</small></label>
                    <fieldset class="emp-hotel-assignment span-2">
                        <legend>Hoteles asignados</legend>
                        <label><input type="checkbox" name="new-emp-hoteles" value="Cumbria Spa&Hotel"> <span>Cumbria Spa&Hotel</span></label>
                        <label><input type="checkbox" name="new-emp-hoteles" value="Sercotel Guadiana"> <span>Sercotel Guadiana</span></label>
                        <small>Marca ambos si el empleado trabaja en los dos hoteles.</small>
                    </fieldset>
                    <label><span>Estado laboral</span><select id="new-emp-estado"><option value="Activo" selected>Activo</option><option value="Baja">Baja</option><option value="Excedencia">Excedencia</option></select></label>
                    <label><span>Fecha de cese / baja</span><input id="new-emp-fecha-baja" type="date" onchange="if(!this.value){ const m=document.getElementById('new-emp-motivo-baja'); if(m){ m.value=''; m.disabled=true; } } else { const m=document.getElementById('new-emp-motivo-baja'); if(m) m.disabled=false; }"><small>&Uacute;ltimo d&iacute;a activo inclusive</small></label>
                    <label><span>Motivo de cese</span><input id="new-emp-motivo-baja" type="text" placeholder="Ej. Fin de contrato, desestimaci&oacute;n..." disabled></label>
                    <label><span>Email</span><input id="new-emp-email" type="email"></label>
                    <label><span>Tel&eacute;fono</span><input id="new-emp-telefono" type="text"></label>
                    <div id="supportReducedNotice" class="emp-support-note span-2" hidden>Personal de apoyo/ocasional: ficha reducida. No computa vacaciones ni descansos pendientes.</div>
                    <label data-balance-field><span>Vacaciones/a&ntilde;o</span><input id="new-emp-vac-anuales" type="number" min="0" step="1" value="44"></label>
                    <label data-balance-field><span>Ajuste vacaciones</span><input id="new-emp-vac-ajuste" type="number" step="1" value="0"></label>
                    <label data-balance-field><span>Ajuste descansos</span><input type="number" step="1" value="0" readonly><small>Se regula desde la ficha, en Resumen, con motivo obligatorio.</small></label>
                    <label class="span-2"><span>Observaciones</span><textarea id="new-emp-observaciones" rows="3"></textarea></label>
                    <div class="emp-edit-actions span-2">
                        <span id="empProfileSaveStatus">Completa la ficha y guarda para crear el empleado.</span>
                        <button type="submit" class="emp-save-btn"><i class="fas fa-user-plus"></i> Crear empleado</button>
                    </div>
                </form>
            </section>
        </div>
    `;
};

window.saveNewEmployeeInline = async (event) => {
    if (event?.preventDefault) event.preventDefault();
    const status = document.getElementById('empProfileSaveStatus');
    const setStatus = (text, cls = '') => {
        if (!status) return;
        status.textContent = text;
        status.className = cls;
    };
    const idInterno = document.getElementById('new-emp-id-interno')?.value || (window.nextEmployeeInternalId ? window.nextEmployeeInternalId() : 'EMP-0001');
    const id = document.getElementById('new-emp-id')?.value || idInterno;
    const nombre = document.getElementById('new-emp-nombre')?.value?.trim() || '';
    const hotel = document.getElementById('new-emp-hotel')?.value || '';
    const tipo = document.getElementById('new-emp-tipo')?.value || 'fijo';
    const rol = document.getElementById('new-emp-rol')?.value || 'titular';
    const estado = document.getElementById('new-emp-estado')?.value || 'Activo';
    const hotelesAsignados = Array.from(document.querySelectorAll('input[name="new-emp-hoteles"]:checked')).map(input => input.value);
    if (hotel && !hotelesAsignados.includes(hotel)) hotelesAsignados.unshift(hotel);
    if (!nombre) { setStatus('El nombre es obligatorio.', 'error'); return; }
    if (!hotel) { setStatus('Selecciona el hotel principal.', 'error'); return; }
    if ((window.empleadosGlobales || []).some(emp => String(emp.id_interno || '').toUpperCase() === idInterno.toUpperCase() || String(emp.id || '').toUpperCase() === id.toUpperCase())) {
        setStatus('Ese ID ya existe. Cierra y vuelve a abrir la ficha para generar otro.', 'error');
        return;
    }
    const isReducedSupport = ['apoyo', 'ocasional'].includes(String(tipo).toLowerCase());
    const payload = {
        id,
        id_interno: idInterno,
        nombre,
        email: document.getElementById('new-emp-email')?.value?.trim() || null,
        telefono: document.getElementById('new-emp-telefono')?.value?.trim() || null,
        hotel: hotel,
        hotel_id: hotel,
        hoteles_asignados: hotelesAsignados,
        puesto: document.getElementById('new-emp-puesto')?.value?.trim() || null,
        categoria: document.getElementById('new-emp-puesto')?.value?.trim() || null,
        tipo,
        tipo_personal: tipo,
        contrato: tipo,
        rol,
        rol_operativo: rol,
        estado,
        estado_empresa: estado,
        activo: estado === 'Activo',
        vacaciones_anuales: isReducedSupport ? null : Number(document.getElementById('new-emp-vac-anuales')?.value || 44),
        ajuste_vacaciones_dias: isReducedSupport ? 0 : Number(document.getElementById('new-emp-vac-ajuste')?.value || 0),
        ajuste_descansos_dias: 0,
        observaciones: document.getElementById('new-emp-observaciones')?.value?.trim() || null
    };
    try {
        setStatus('Creando empleado...', 'pending');
        await window.TurnosDB.upsertEmpleado(payload);
        window.empleadosGlobales = await window.TurnosDB.getEmpleados();
        if (window.populateEmployees) await window.populateEmployees();
        setStatus('Empleado creado correctamente.', 'saved');
        await window.openEmpDrawer(id);
        window._employeeProfileTab = 'profile';
        window.renderEmployeeProfile();
    } catch (e) {
        console.error('[EMP CREATE ERROR]', e);
        setStatus('Error al crear: ' + e.message, 'error');
    }
};
window.openEmpDrawer = async (id) => {
    window._lastEmployeeProfileId = window._employeeProfileId;
    window._employeeProfileId = id;
    window._employeeProfileTab = 'summary';
    window._employeeProfileDate = window.isoDate(new Date());

    const drawer = $('#empDrawer');
    const body = $('#drawerBody');
    if (drawer) {
        drawer.classList.add('open');
        const hasWarmCache = window._employeeProfileDataCache && (Date.now() - window._employeeProfileDataCache.ts) < 60000;
        if (body && !hasWarmCache) {
            body.innerHTML = '<div style="padding:4rem 2rem; text-align:center; color:var(--text-dim); font-weight:700;">⏳ Cargando ficha del empleado...</div>';
        }
    }

    const ajustesPromise = window.TurnosDB?.fetchAjustesDescanso
        ? window.TurnosDB.fetchAjustesDescanso(id, null, 100)
        : Promise.resolve([]);

    const [, ajustes] = await Promise.all([
        window.loadEmployeeProfileBaseRows(id, window._employeeProfileDate),
        ajustesPromise
    ]);

    if (window._employeeProfileId !== id) return;
    window._employeeRestAdjustmentLogs = ajustes || [];

    if (drawer) {
        drawer.classList.add('open');
        window.renderEmployeeProfile();
    }
};
window.closeEmpDrawer = () => {
    if ($('#empDrawer')) $('#empDrawer').classList.remove('open');
};

window.setEmployeeProfileTab = (tab) => {
    window._employeeProfileTab = tab;
    window.renderEmployeeProfile();
};

window.setEmployeeProfileHistoryFilter = (filter) => {
    window._employeeProfileHistoryFilter = filter || 'all';
    window.renderEmployeeProfile();
};

window.setEmployeeProfileChangeFilter = (filter) => {
    window._employeeProfileChangeFilter = filter || 'all';
    window.renderEmployeeProfile();
};

window.moveEmployeeProfilePeriod = async (months) => {
    const d = new Date(window._employeeProfileDate + 'T12:00:00');
    d.setMonth(d.getMonth() + months);
    window._employeeProfileDate = window.isoDate(d);
    
    const newYear = d.getFullYear();
    if (window._employeeProfileYear && window._employeeProfileYear !== newYear) {
        window._employeeProfileYear = newYear;
    }

    await window.loadEmployeeProfileBaseRows(window._employeeProfileId, window._employeeProfileDate);
    window.renderEmployeeProfile();
};

window.setEmployeeProfileGlobalYear = async (year) => {
    const parsedYear = Number(year);
    if (!Number.isFinite(parsedYear)) return;
    window._employeeProfileYear = parsedYear;
    if (window._employeeProfileId && window.loadEmployeeProfileBaseRows) {
        await window.loadEmployeeProfileBaseRows(window._employeeProfileId, window._employeeProfileDate);
    }
    if (window._employeeProfileId && window.TurnosDB?.fetchAjustesDescanso) {
        window._employeeRestAdjustmentLogs = await window.TurnosDB.fetchAjustesDescanso(window._employeeProfileId, null, 100);
    }
    window.renderEmployeeProfile();
};

window.openEmployeeDayDetail = (date) => {
    console.log("Detalle del día:", date);
    // Podríamos abrir un mini-modal con los detalles técnicos del turno resuelto
};

window.toggleEmployeeSupportFields = (type) => {
    const reduced = ['apoyo', 'ocasional'].includes(String(type || '').toLowerCase());
    document.querySelectorAll('[data-balance-field]').forEach(el => { el.hidden = reduced; });
    const note = document.getElementById('supportReducedNotice');
    if (note) note.hidden = !reduced;
};
window.renderEmployeeProfileEditForm = (emp, model) => {
    const currentEstado = emp.estado_empresa || emp.estado || (emp.activo === false ? 'Baja' : 'Activo');
    const currentTipo = emp.tipo_personal || emp.contrato || emp.tipo || 'fijo';
    const currentHotel = emp.hotel_id || emp.hotel || '';
    const assignedHotelsRaw = Array.isArray(emp.hoteles_asignados) ? emp.hoteles_asignados : (typeof emp.hoteles_asignados === 'string' ? emp.hoteles_asignados.split(/[,;|]/).map(h => h.trim()).filter(Boolean) : []);
    const assignedHotels = new Set(assignedHotelsRaw.length ? assignedHotelsRaw : (currentHotel ? [currentHotel] : []));
    const isReducedSupport = ['apoyo', 'ocasional'].includes(String(currentTipo).toLowerCase());
    const currentRole = window.employeeConfiguredRole ? window.employeeConfiguredRole(emp) : (emp.rol_operativo || emp.rol || 'titular');
    return `
        <section class="emp-card glass emp-edit-card" style="padding:20px; border-radius:18px; border:1px solid var(--border);">
            <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:16px; margin-bottom:16px;">
                <div>
                    <h3 style="margin:0; font-size:0.95rem; font-weight:900; color:var(--text);">Datos de ficha</h3>
                    <div style="margin-top:4px; font-size:0.74rem; color:var(--text-dim); font-weight:700;">El identificador interno queda bloqueado para preservar la integridad del cuadrante.</div>
                </div>
                <span class="emp-id-lock"><i class="fas fa-lock"></i> ${escapeHtml(emp.id_interno || emp.id || 'Sin ID')}</span>
            </div>
            <form class="emp-edit-form" onsubmit="window.saveEmployeeProfileInline(event)">
                <label><span>ID interno</span><input type="text" value="${escapeHtml(emp.id_interno || '')}" disabled><small>No editable</small></label>
                <label><span>ID t&eacute;cnico</span><input type="text" value="${escapeHtml(emp.id || '')}" disabled><small>Clave de sistema</small></label>
                <label><span>Nombre</span><input id="edit-emp-nombre" type="text" value="${escapeHtml(emp.nombre || '')}"></label>
                <label><span>Puesto</span><input id="edit-emp-puesto" type="text" value="${escapeHtml(emp.puesto || emp.categoria || '')}"></label>
                <label><span>Hotel principal</span><select id="edit-emp-hotel">
                    <option value="">Seleccionar</option>
                    <option value="Cumbria Spa&Hotel" ${currentHotel === 'Cumbria Spa&Hotel' ? 'selected' : ''}>Cumbria Spa&Hotel</option>
                    <option value="Sercotel Guadiana" ${currentHotel === 'Sercotel Guadiana' ? 'selected' : ''}>Sercotel Guadiana</option>
                </select></label>
                <label><span>Tipo</span><select id="edit-emp-tipo" onchange="window.toggleEmployeeSupportFields?.(this.value)">
                    ${['fijo', 'apoyo', 'ocasional', 'sustituto'].map(tipo => `<option value="${tipo}" ${String(currentTipo).toLowerCase() === tipo ? 'selected' : ''}>${tipo.charAt(0).toUpperCase() + tipo.slice(1)}</option>`).join('')}
                </select></label>
                <label class="emp-role-field"><span>Rol</span><select id="edit-emp-rol">
                    ${window.employeeRoleOptionsHTML(currentRole)}
                </select><small>Funci&oacute;n base para el control operativo.</small></label>
                <fieldset class="emp-hotel-assignment span-2">
                    <legend>Hoteles asignados</legend>
                    <label><input type="checkbox" name="edit-emp-hoteles" value="Cumbria Spa&Hotel" ${assignedHotels.has('Cumbria Spa&Hotel') ? 'checked' : ''}> <span>Cumbria Spa&Hotel</span></label>
                    <label><input type="checkbox" name="edit-emp-hoteles" value="Sercotel Guadiana" ${assignedHotels.has('Sercotel Guadiana') ? 'checked' : ''}> <span>Sercotel Guadiana</span></label>
                    <small>Marca ambos si el empleado trabaja en los dos hoteles.</small>
                </fieldset>
                <label><span>Estado laboral</span><select id="edit-emp-estado">
                    ${['Activo', 'Baja', 'Excedencia'].map(estado => `<option value="${estado}" ${currentEstado === estado ? 'selected' : ''}>${estado}</option>`).join('')}
                </select></label>
                <label><span>Fecha de cese / baja</span><input id="edit-emp-fecha-baja" type="date" value="${escapeHtml(emp.fecha_baja ? String(emp.fecha_baja).slice(0, 10) : '')}" onchange="if(!this.value){ const m=document.getElementById('edit-emp-motivo-baja'); if(m){ m.value=''; m.disabled=true; } } else { const m=document.getElementById('edit-emp-motivo-baja'); if(m) m.disabled=false; }"><small>&Uacute;ltimo d&iacute;a activo inclusive</small></label>
                <label><span>Motivo de cese</span><input id="edit-emp-motivo-baja" type="text" placeholder="Ej. Fin de contrato, desestimaci&oacute;n..." value="${escapeHtml(emp.motivo_baja || '')}" ${emp.fecha_baja ? '' : 'disabled'}></label>
                <label><span>Email</span><input id="edit-emp-email" type="email" value="${escapeHtml(emp.email || '')}"></label>
                <label><span>Tel&eacute;fono</span><input id="edit-emp-telefono" type="text" value="${escapeHtml(emp.telefono || '')}"></label>
                <div id="supportReducedNotice" class="emp-support-note span-2" ${isReducedSupport ? '' : 'hidden'}>Personal de apoyo/ocasional: ficha reducida. No computa vacaciones ni descansos pendientes.</div>
                <label data-balance-field ${isReducedSupport ? 'hidden' : ''}><span>Vacaciones/a&ntilde;o</span><input id="edit-emp-vac-anuales" type="number" min="0" step="1" value="${escapeHtml(emp.vacaciones_anuales || model?.vacaciones?.derechoAnual || 44)}"></label>
                <label data-balance-field ${isReducedSupport ? 'hidden' : ''}><span>Ajuste vacaciones</span><input id="edit-emp-vac-ajuste" type="number" step="1" value="${escapeHtml(emp.ajuste_vacaciones_dias || 0)}"></label>
                <label data-balance-field ${isReducedSupport ? 'hidden' : ''}><span>Ajuste descansos</span><input type="number" step="1" value="${escapeHtml(emp.ajuste_descansos_dias || 0)}" readonly><small>Se regula desde Resumen con motivo obligatorio.</small></label>
                <label class="span-2"><span>Observaciones</span><textarea id="edit-emp-observaciones" rows="3">${escapeHtml(emp.observaciones || emp.notas || '')}</textarea></label>
                <div class="emp-edit-actions span-2">
                    <span id="empProfileSaveStatus">El ID no se modifica en este formulario.</span>
                    <button type="submit" class="emp-save-btn">Guardar cambios</button>
                </div>
            </form>
        </section>
    `;
};
window.renderEmployeeProfile = () => {
    const drawer = $('#empDrawer');
    const body = $('#drawerBody');
    const drawerHeader = drawer?.querySelector('.drawer-header');
    if (!drawer || !body) return;
    try {
    const currentTab = window._employeeProfileTab || 'summary';
    const refISO = window._employeeProfileDate || window.isoDate(new Date());
    const model = window.buildEmployeeProfileModel(window._employeeProfileId, refISO);
    if (!model) {
        body.innerHTML = '<div style="padding:4rem; text-align:center; opacity:0.5;">Empleado no encontrado.</div>';
        return;
    }
    drawer.classList.add('open');
    const emp = model.emp;
    const refDate = new Date(`${refISO}T12:00:00`);
    const titlePeriod = refDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    const currentShiftLabel = model.hoy ? window.employeeShiftLabel(model.hoy).replace('&mdash;', '—') : 'No informado';
    const nextShiftLabel = model.proximoTurno ? `${window.employeeShiftLabel(model.proximoTurno).replace('&mdash;', '—')} · ${window.fmtDateLegacy(model.proximoTurno.fecha)}` : 'Sin turno futuro';
    const incidenciaLabel = model.incidenciaActiva ? window.employeeProfileEventLabel(model.incidenciaActiva) : 'Sin incidencia';
    const assignedHotels = Array.isArray(emp.hoteles_asignados) ? emp.hoteles_asignados.filter(Boolean) : (typeof emp.hoteles_asignados === 'string' ? emp.hoteles_asignados.split(/[,;|]/).map(h => h.trim()).filter(Boolean) : []);
    const assignedHotelLabel = assignedHotels.length > 1 ? 'Ambos hoteles' : (assignedHotels[0] || emp.hotel || 'No informado');
    
    const netVal = model.vacaciones?.neto || 0;
    const absNetVal = Math.abs(netVal);
    const isNegative = netVal < 0;
    const restWeeklyPendingValue = model.pendingPolicy.applies ? Math.max(0, Number(model.resumenGlobal.descansoPendiente || 0)) : 'No aplica';
    const kpiBalanceLabel = model.vacaciones?.applies ? (isNegative ? 'Vacaciones: exceso planificado' : 'Vacaciones: pendiente de planificar') : 'Vacaciones: pendiente de planificar';
    const kpiBalanceValue = model.vacaciones?.applies ? `${absNetVal} dias` : 'No aplica';
    const kpiBalanceColor = isNegative ? '#ef4444' : '#10b981';
    const carryoverVal = Number(model.vacaciones?.arrastre || 0);
    const carryoverSign = carryoverVal > 0 ? '+' : '';
    const kpiCarryoverHTML = model.vacaciones?.applies && carryoverVal !== 0
        ? `<div style="margin-top:4px; font-size:0.68rem; font-weight:900; color:#dc2626;">${carryoverSign}${carryoverVal} dias de ${model.vacaciones.arrastreAnio}</div>`
        : '';
    const summaryBalanceLabel = model.vacaciones?.applies ? (isNegative ? 'Vacaciones: exceso planificado' : 'Vacaciones: pendiente de planificar') : 'Vacaciones: pendiente de planificar';
    const vacationBalanceLabel = model.vacaciones?.applies ? `${absNetVal} dias` : 'No aplica';

    const tabs = [
        ['summary', 'Resumen'],
        ['profile', 'Ficha'],
        ['turns', 'Turnos'],
        ['vacations', 'Vacaciones'],
        ['leaves', 'Bajas / Permisos'],
        ['changes', 'Cambios de Turno'],
        ['substitutions', 'Sustituciones'],
        ['reinforcements', 'Refuerzos'],
        ['handover', 'Relevo'],
        ['history', 'Historial']
    ];

    const selectedYear = window._employeeProfileYear || refDate.getFullYear();
    const years = (model.availableYears || [selectedYear]).filter(Number.isFinite);
    const globalYearTabs = `<div class="emp-year-tabs" style="display:flex; gap:8px; padding:0 28px 12px; overflow-x:auto; border-bottom:1px solid var(--border);">
        ${years.map(year => `<button type="button" class="emp-year-tab ${year === selectedYear ? 'active' : ''}" onclick="window.setEmployeeProfileGlobalYear(${year})" style="padding:6px 12px; border-radius:12px; border:1px solid var(--border); background:${year === selectedYear ? 'var(--accent)' : 'transparent'}; color:${year === selectedYear ? 'white' : 'var(--text)'}; font-weight:700; cursor:pointer; font-size:0.8rem; white-space:nowrap;">${year}</button>`).join('')}
    </div>`;

    if (drawerHeader) {
        drawerHeader.innerHTML = `
            <div class="emp-drawer-topbar" style="display:flex; align-items:center; justify-content:space-between; gap:16px; padding:18px 28px 12px;">
                <h3 id="drawerTitle" style="margin:0; font-size:0.98rem; font-weight:800; color:var(--text);">Detalle Empleado</h3>
                <button class="btn-close-drawer" onclick="window.closeEmpDrawer()" aria-label="Cerrar" style="margin-left:auto;">&times;</button>
            </div>
            ${globalYearTabs}
            <div class="emp-tabs-nav" style="display:flex; gap:10px; border-bottom:1px solid var(--border); padding:12px 28px 12px; flex-wrap:wrap;">
                ${tabs.map(([key, label]) => `<button class="emp-tab-btn ${currentTab === key ? 'active' : ''}" onclick="window.setEmployeeProfileTab('${key}')" style="background:none; border:none; padding:8px 4px; color:var(--text-dim); font-weight:700; cursor:pointer; font-size:0.83rem;">${label}</button>`).join('')}
            </div>
        `;
    }
    const monthRows = (model.calendario || []).filter(day => !day.outsideMonth);
    const renderRowsTable = (rows, emptyText) => rows.length > 0 ? `<div style="display:grid; gap:10px;">${rows.map(row => `<div style="display:grid; grid-template-columns:92px 1fr 1fr 120px; gap:12px; align-items:center; padding:12px 14px; border:1px solid var(--border); border-radius:14px; background:white;"><strong style="font-size:0.78rem; color:var(--text);">${escapeHtml(window.fmtDateLegacy(row.fecha))}</strong><span style="font-size:0.78rem; color:var(--text);">${row.main}</span><span style="font-size:0.76rem; color:var(--text-dim);">${row.secondary || '—'}</span><span style="font-size:0.74rem; color:${row.badgeColor || 'var(--accent)'}; font-weight:700; text-align:right;">${row.badge || '—'}</span></div>`).join('')}</div>` : `<div style="padding:26px; text-align:center; opacity:0.45; font-size:0.82rem;">${emptyText}</div>`;
    const alertHTML = model.alerts.length > 0 ? `<section class="emp-card glass" style="padding:18px 20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 12px; font-size:0.88rem; font-weight:800;">Alertas</h3><div style="display:grid; gap:10px;">${model.alerts.map(alert => `<div class="emp-alert-box" style="display:flex; align-items:flex-start; gap:10px; padding:11px 13px; border-radius:13px; border:1px solid ${alert.level === 'danger' ? 'rgba(239,68,68,0.25)' : 'rgba(245,158,11,0.25)'}; background:${alert.level === 'danger' ? 'rgba(239,68,68,0.06)' : 'rgba(245,158,11,0.06)'};"><i class="fas ${alert.level === 'danger' ? 'fa-triangle-exclamation' : 'fa-circle-info'}" style="color:${alert.level === 'danger' ? '#dc2626' : '#d97706'};"></i><span style="font-size:0.8rem; font-weight:600; color:var(--text);">${escapeHtml(alert.text)}</span></div>`).join('')}</div></section>` : '';
    const headerHTML = `<div class="emp-premium-header"><div class="emp-header-info"><div class="emp-avatar" style="background:var(--accent); color:white; width:52px; height:52px; border-radius:15px; display:flex; align-items:center; justify-content:center; font-size:1.3rem; font-weight:800; box-shadow:0 8px 16px rgba(0,0,0,0.08);">${escapeHtml((emp.nombre || 'E').charAt(0))}</div><div class="emp-title-block"><h2 style="margin:0; font-size:1.2rem; font-weight:800; color:var(--text);">${escapeHtml(emp.nombre)}</h2><div style="margin-top:4px; font-size:0.74rem; color:#94a3b8; font-weight:600;">${escapeHtml(emp.id_interno || 'No informado')}</div><div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:10px;"><span class="status-pill ${model.typeMeta.cls}">${escapeHtml(model.typeMeta.label)}</span><span class="status-pill ${model.laborStatus.cls}">${escapeHtml(model.laborStatus.label)}</span><span class="status-pill ${model.currentRoleMeta.cls}">${escapeHtml(model.currentRoleMeta.label)}</span><span class="status-pill activo">${escapeHtml(assignedHotelLabel)}</span></div></div></div><div class="emp-header-actions" style="display:grid; gap:4px; text-align:right; max-width:230px;"><div style="font-size:0.72rem; color:var(--text-dim); font-weight:700; text-transform:uppercase;">Edición</div><div style="font-size:0.82rem; color:var(--text); font-weight:700;">ID protegido</div><div style="font-size:0.72rem; color:var(--text-dim); line-height:1.35;">El ID interno no se edita. El resto de datos se gestiona desde la pesta&ntilde;a Ficha.</div></div></div>`;
    const pendingTopDays = ((model.pendingPolicy && model.pendingPolicy.dayList) || []);
    const pendingTopDetailHTML = currentTab === 'summary' && model.pendingPolicy.applies && pendingTopDays.length > 0
        ? `<section class="emp-card glass" style="padding:16px 18px; border-radius:16px; border:1px solid rgba(185,28,28,0.22); margin:-4px 0 18px; background:rgba(254,242,242,0.55);"><div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:12px;"><h3 style="margin:0; font-size:0.85rem; font-weight:900; color:#991b1b;">Dias pendientes de turno</h3><span style="font-size:0.78rem; font-weight:900; color:#991b1b;">${pendingTopDays.length} dias</span></div><div style="display:flex; flex-wrap:wrap; gap:8px;">${pendingTopDays.map(day => { const baseMeta = window.employeeProfileShiftCodeMeta(day.turnoBase || day.detalle?.turnoBase); return `<span style="display:inline-flex; align-items:center; gap:6px; padding:7px 10px; border-radius:999px; border:1px solid rgba(185,28,28,0.20); background:white; font-size:0.76rem; font-weight:800; color:var(--text);"><strong>${escapeHtml(window.fmtDateLegacy(day.fecha))}</strong><span style="color:var(--text-dim);">base ${escapeHtml(baseMeta.label || baseMeta.code || 'N/D')}</span></span>`; }).join('')}</div></section>`
        : '';
    const kpiHTML = `<div class="emp-kpi-grid" style="display:grid; grid-template-columns:repeat(6, minmax(120px, 1fr)); gap:12px; margin-bottom:18px;"><div class="emp-kpi-card glass" style="padding:14px; border-radius:16px; border:1px solid var(--border);"><label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">Rol actual</label><strong style="font-size:0.98rem; color:var(--text);">${escapeHtml(model.currentRoleMeta.label)}</strong></div><div class="emp-kpi-card glass" style="padding:14px; border-radius:16px; border:1px solid var(--border);"><label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">Estado operativo</label><strong style="font-size:0.98rem; color:var(--text);">${escapeHtml(currentShiftLabel)}</strong></div><div class="emp-kpi-card glass" style="padding:14px; border-radius:16px; border:1px solid var(--border);"><label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">Próximo turno</label><strong style="font-size:0.9rem; color:var(--text);">${escapeHtml(nextShiftLabel)}</strong></div><div class="emp-kpi-card glass" style="padding:14px; border-radius:16px; border:1px solid var(--border);"><label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">Incidencia</label><strong style="font-size:0.9rem; color:var(--text);">${escapeHtml(incidenciaLabel)}</strong></div><div class="emp-kpi-card glass" style="padding:14px; border-radius:16px; border:1px solid var(--border);"><label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">Descansos semanales pendientes</label><strong style="font-size:0.98rem; color:var(--text);">${escapeHtml(restWeeklyPendingValue)}</strong><div style="margin-top:4px; font-size:0.66rem; font-weight:800; color:var(--text-dim);">saldo anual de descansos</div></div><div class="emp-kpi-card glass" style="padding:14px; border-radius:16px; border:1px solid var(--border);"><label style="display:block; font-size:0.6rem; font-weight:800; color:var(--text-dim); text-transform:uppercase; margin-bottom:4px;">${kpiBalanceLabel}</label><strong style="font-size:0.98rem; color:${kpiBalanceColor};">${escapeHtml(kpiBalanceValue)}</strong><div style="margin-top:4px; font-size:0.66rem; font-weight:800; color:var(--text-dim);">saldo anual de vacaciones</div>${kpiCarryoverHTML}</div></div>`;
    let tabContent = '';
    if (currentTab === 'summary') {
        const pendingRows = ((model.pendingPolicy && model.pendingPolicy.dayList) || []).map(day => {
            const baseMeta = window.employeeProfileShiftCodeMeta(day.turnoBase || day.detalle?.turnoBase);
            return {
                fecha: day.fecha,
                main: `<strong>Turno sin resolver</strong>`,
                secondary: `Turno base: ${escapeHtml(baseMeta.label || baseMeta.code || 'No informado')}`,
                badge: 'Pendiente',
                badgeColor: '#b91c1c'
            };
        });
        const descansoSaldo = Number(model.resumenGlobal.descansoPendiente || 0);
        const descansoSaldoLabel = descansoSaldo > 0 ? `+${descansoSaldo}` : String(descansoSaldo);
        const restIncidentRows = ((model.weeklyRestBalance && model.weeklyRestBalance.incidencias) || []).map(item => ({
            fecha: item.fecha,
            main: `<strong>${escapeHtml(item.label)}</strong>`,
            secondary: `Semana ${escapeHtml(window.employeeProfileDateRangeLabel(item.weekStart, item.weekEnd))} - trabajados: ${escapeHtml(String(item.workedCount ?? 0))}/5 - descansos reales: ${escapeHtml(String(item.restCount ?? 0))}/${escapeHtml(String(item.expectedRests ?? 2))}`,
            badge: item.delta > 0 ? 'Pendiente' : 'Exceso',
            badgeColor: item.delta > 0 ? '#b91c1c' : '#d97706'
        }));
        const restAdjustmentRows = ((model.restAdjustmentLogs || [])).map(log => {
            const created = String(log.created_at || '').slice(0, 10);
            const diff = Number(log.diferencia ?? (Number(log.valor_nuevo || 0) - Number(log.valor_anterior || 0)));
            return {
                fecha: created,
                main: `<strong>${diff > 0 ? '+' : ''}${escapeHtml(String(diff))} dia${Math.abs(diff) === 1 ? '' : 's'}</strong>`,
                secondary: `${escapeHtml(log.motivo || 'Sin motivo')} Ã‚· antes ${escapeHtml(String(log.valor_anterior ?? 0))}, ahora ${escapeHtml(String(log.valor_nuevo ?? 0))}`,
                badge: escapeHtml(log.usuario || 'WEB_ADMIN'),
                badgeColor: '#2563eb'
            };
        });
        const restAdjustmentFieldHTML = `<form class="emp-profile-field span-6 emp-rest-adjustment-form" onsubmit="window.saveEmployeeRestAdjustmentInline(event)" style="display:grid; gap:8px;"><dt>Ajuste manual</dt><dd style="display:grid; gap:8px; margin:0;"><div style="display:flex; align-items:center; gap:8px;"><input id="emp-rest-adjustment" type="number" step="1" value="${escapeHtml(model.descansos.ajusteManual || 0)}" style="width:86px; height:38px; border:1px solid var(--border); border-radius:10px; padding:0 10px; font-weight:900; color:var(--text); background:white;"><button type="submit" class="btn-premium" style="height:38px; padding:0 14px; border-radius:10px; font-size:0.72rem; font-weight:900;">Guardar</button><span id="empRestAdjustmentStatus" style="font-size:0.68rem; font-weight:800; color:var(--text-dim);"></span></div><textarea id="emp-rest-adjustment-reason" rows="2" maxlength="280" placeholder="Motivo obligatorio de la regularizaci&oacute;n..." style="width:100%; min-height:58px; border:1px solid var(--border); border-radius:12px; padding:10px 12px; font-weight:700; color:var(--text); background:white; resize:vertical;">${escapeHtml(emp.ajuste_descansos_motivo || '')}</textarea><small style="font-size:0.68rem; color:var(--text-dim); font-weight:700;">Cada ajuste queda registrado con fecha, usuario, valor anterior, valor nuevo y motivo.</small></dd></form>`;
        const restIncidentHTML = model.pendingPolicy.applies
            ? `<section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid rgba(185,28,28,0.22); background:rgba(255,251,235,0.45);"><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">C&oacute;mputo anual de descansos</h3><div style="display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:10px; margin-bottom:14px;">${window.renderEmployeeProfileField(['Descansos esperados', model.descansos.esperados || 0])}${window.renderEmployeeProfileField(['Descansos reales', model.descansos.reales || 0])}${restAdjustmentFieldHTML}${window.renderEmployeeProfileField(['Saldo anual descanso', descansoSaldoLabel])}</div><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">Registro de ajustes manuales</h3><div style="margin-bottom:16px;">${renderRowsTable(restAdjustmentRows, 'No hay ajustes manuales registrados en este a&ntilde;o.')}</div><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">Incidencias de descanso</h3>${renderRowsTable(restIncidentRows, 'No hay incidencias de descanso.')}</section>`
            : '';
        const pendingDetailHTML = restIncidentHTML;
        tabContent = `<div style="display:grid; gap:18px;"><div class="emp-grid" style="display:grid; grid-template-columns:1.1fr 1fr; gap:18px;"><section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">Identidad y estado</h3><div style="display:grid; gap:10px;">${window.renderEmployeeProfileField(['Hotel principal', emp.hotel || 'No informado'])}${window.renderEmployeeProfileField(['Hoteles asignados', assignedHotelLabel])}${window.renderEmployeeProfileField(['Tipo de empleado', model.typeMeta.label])}${window.renderEmployeeProfileField(['Estado laboral', model.laborStatus.label])}${window.renderEmployeeProfileField(['Rol operativo actual', model.currentRoleMeta.label])}${window.renderEmployeeProfileField(['Próximo turno', nextShiftLabel])}${window.renderEmployeeProfileField(['Incidencia activa', incidenciaLabel])}</div></section><section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">KPIs del año ${selectedYear}</h3><div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px;">${window.renderEmployeeProfileField(['Turnos base', model.periodKpis.turnosBase])}${window.renderEmployeeProfileField(['Turnos trabajados', model.periodKpis.turnosTrabajados])}${window.renderEmployeeProfileField(['Mañanas', model.periodKpis.mananas])}${window.renderEmployeeProfileField(['Tardes', model.periodKpis.tardes])}${window.renderEmployeeProfileField(['Noches', model.periodKpis.noches])}${window.renderEmployeeProfileField(['Descansos', model.periodKpis.descansos])}${window.renderEmployeeProfileField(['Vacaciones', model.periodKpis.vacaciones])}${window.renderEmployeeProfileField(['Baja / IT', model.periodKpis.bajaIt])}${window.renderEmployeeProfileField(['Permisos', model.periodKpis.permisos])}${window.renderEmployeeProfileField(['Bajas / Permisos total', model.periodKpis.bajasPermisos])}${window.renderEmployeeProfileField(['Cambios de turno', model.periodKpis.cambiosTurno])}${window.renderEmployeeProfileField(['Sustituciones realizadas', model.periodKpis.sustitucionesRealizadas])}${window.renderEmployeeProfileField(['Sustituciones recibidas', model.periodKpis.sustitucionesRecibidas])}${window.renderEmployeeProfileField(['Refuerzos explícitos', model.periodKpis.refuerzosExplicitos])}</div></section></div><section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">Vision anual ${selectedYear}</h3><div style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:10px;">${window.renderEmployeeProfileField(['Total planificado año', model.vacaciones.applies ? `${model.vacaciones.planificadas} dias` : 'No aplica'])}${window.renderEmployeeProfileField(['Bajas / Permisos', model.annualKpis.bajasPermisos])}${window.renderEmployeeProfileField(['Cambios de turno', model.annualKpis.cambiosTurno])}${window.renderEmployeeProfileField(['Sustituciones realizadas', model.annualKpis.sustitucionesRealizadas])}${window.renderEmployeeProfileField(['Sustituciones recibidas', model.annualKpis.sustitucionesRecibidas])}${window.renderEmployeeProfileField(['Refuerzos explícitos', model.annualKpis.refuerzosExplicitos])}</div></section><section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">Descansos y vacaciones</h3><div style="display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:10px;">${window.renderEmployeeProfileField(['Cuenta descansos semanales', model.pendingPolicy.applies ? 'Sí' : 'No'])}${window.renderEmployeeProfileField(['Turnos pendientes de resolver', model.pendingPolicy.applies ? model.periodKpis.diasPendiente : 'No aplica'])}${window.renderEmployeeProfileField(['Descansos semanales pendientes', model.pendingPolicy.applies ? model.resumenGlobal.descansoPendiente : 'No aplica'])}${window.renderEmployeeProfileField([summaryBalanceLabel, vacationBalanceLabel])}</div></section>${pendingDetailHTML}${alertHTML}</div>`;
    } else if (currentTab === 'profile') {
        tabContent = window.renderEmployeeProfileEditForm(emp, model);
    } else if (currentTab === 'turns') {
        const tableRows = monthRows.map(day => { const resolvedLabel = window.employeeShiftLabel(day).replace('&mdash;', '—'); const finalMeta = window.employeeProfileShiftCodeMeta(resolvedLabel); const baseMeta = window.employeeProfileShiftCodeMeta(day.turnoBase || day.detalle?.turnoBase); return { fecha: day.fecha, main: `<strong>${escapeHtml(day.diaSemana || new Date(`${day.fecha}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short' }))}</strong> · ${escapeHtml(day.hotel || day.detalle?.hotel || model.hotelActual || 'No informado')}`, secondary: `Base: ${escapeHtml(baseMeta.label || baseMeta.code)} · Resuelto: ${escapeHtml(finalMeta.label || resolvedLabel)}${day.cambio ? ' 🔄' : ''}${finalMeta.code === 'N' ? ' 🌙' : ''}${day.sustitucion ? ' · Sustitución' : ''}${day.incidencia ? ` · ${escapeHtml(window.employeeProfileEventLabel(day.incidencia))}` : ''}`, badge: escapeHtml(day.detalle?.origen || day.incidencia?.tipo || (day.sustitucion ? 'sustitucion' : 'base')) }; });
        tabContent = `<div style="display:grid; grid-template-columns:1.2fr 0.9fr; gap:18px; align-items:start;"><section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px;"><div><h3 style="margin:0; font-size:0.9rem; font-weight:800;">Turnos del periodo</h3><div style="font-size:0.72rem; color:var(--text-dim); font-weight:700; margin-top:4px;">Navegacion mensual</div></div><div style="display:flex; gap:8px;"><button onclick="window.moveEmployeeProfilePeriod(-1)" class="btn-premium" aria-label="Mes anterior" title="Mes anterior" style="padding:8px 12px; min-width:118px; border-radius:12px; font-weight:800;"><i class="fas fa-chevron-left" style="margin-right:8px;"></i>Anterior</button><button onclick="window.moveEmployeeProfilePeriod(1)" class="btn-premium" aria-label="Mes siguiente" title="Mes siguiente" style="padding:8px 12px; min-width:118px; border-radius:12px; font-weight:800;">Siguiente<i class="fas fa-chevron-right" style="margin-left:8px;"></i></button></div></div><div style="margin-bottom:12px; font-size:0.8rem; color:var(--accent); font-weight:800; text-transform:capitalize;">${titlePeriod}</div>${renderRowsTable(tableRows, 'No hay turnos para este periodo.')}</section><section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">Calendario</h3>${window.renderEmployeeProfileCalendar(model)}</section></div>`;
    } else if (currentTab === 'vacations') {
        const vacRows = (model.yearGroupedVacs || []).sort((a, b) => String(a.fecha_inicio || '').localeCompare(String(b.fecha_inicio || ''))).map(ev => {
            const start = ev.fecha_inicio;
            const end = ev.fecha_fin || ev.fecha_inicio || start;
            let totalDays = 0;
            let excludedDays = 0;
            if (start) {
                let currDate = new Date(`${start}T12:00:00`);
                const endDate = new Date(`${end}T12:00:00`);
                while (currDate <= endDate) {
                    const dateStr = window.isoDate(currDate);
                    const dateYear = Number(dateStr.slice(0, 4));
                    if (dateYear === refDate.getFullYear()) {
                        if (model.sickLeaveDates?.has(dateStr)) {
                            excludedDays++;
                        } else {
                            totalDays++;
                        }
                    }
                    currDate.setDate(currDate.getDate() + 1);
                }
            }
            const opStatus = window.getVacationOperationalStatus(ev, {
                todayISO: window.isoDate(new Date()),
                totalDays: totalDays + excludedDays,
                computables: totalDays,
                noComputables: excludedDays
            });
            const textDuracion = excludedDays > 0
                ? `${totalDays} días computables · <span style="color:#ef4444;">${excludedDays} no computables por baja/IT</span>`
                : `${totalDays} días naturales`;
            
            let badgeColor = 'var(--accent)';
            if (opStatus.label === 'Consumida') badgeColor = '#64748b';
            else if (opStatus.label === 'En curso') badgeColor = '#10b981';
            else if (opStatus.label.includes('baja')) badgeColor = '#ef4444';
            else if (opStatus.label === 'Pendiente') badgeColor = '#3b82f6';
            else if (opStatus.label === 'Anulada') badgeColor = '#dc2626';
            
            return {
                fecha: ev.fecha_inicio,
                main: `<strong>${escapeHtml(window.employeeProfileDateRangeLabel(ev.fecha_inicio, ev.fecha_fin || ev.fecha_inicio))}</strong>`,
                secondary: `${textDuracion}${ev.isGroup ? ' · agrupado' : ''} · ${refDate.getFullYear()}`,
                badge: escapeHtml(opStatus.label),
                badgeColor: badgeColor
            };
        });
        const carryoverFieldHTML = model.vacaciones.applies && model.vacaciones.arrastre !== 0
            ? window.renderEmployeeProfileField([`Arrastre ${model.vacaciones.arrastreAnio}`, `${model.vacaciones.arrastre > 0 ? '+' : ''}${model.vacaciones.arrastre} dias`])
            : '';
        tabContent = `<div style="display:grid; grid-template-columns:1.1fr 0.9fr; gap:18px;"><section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">Vacaciones ${refDate.getFullYear()}</h3>${renderRowsTable(vacRows, 'No hay vacaciones registradas en el ano en curso.')}</section><section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">Saldo vacacional</h3><div style="display:grid; gap:10px;">${window.renderEmployeeProfileField(['Derecho anual', model.vacaciones.applies ? `${model.vacaciones.derechoAnual} dias` : 'No aplica'])}${carryoverFieldHTML}${window.renderEmployeeProfileField(['Disponible total', model.vacaciones.applies ? `${model.vacaciones.disponible} dias` : 'No aplica'])}${window.renderEmployeeProfileField(['Consumidas', model.vacaciones.applies ? `${model.vacaciones.usadas} dias` : 'No aplica'])}${window.renderEmployeeProfileField(['Total planificado ano', model.vacaciones.applies ? `${model.vacaciones.planificadas} dias` : 'No aplica'])}${window.renderEmployeeProfileField(['Futuras / Pendientes', model.vacaciones.applies ? `${model.vacaciones.previstas} dias` : 'No aplica'])}${window.renderEmployeeProfileField(['Ajustes', model.vacaciones.applies ? `${model.vacaciones.saldo >= 0 ? '+' : ''}${model.vacaciones.saldo} dias` : 'No aplica'])}${window.renderEmployeeProfileField([summaryBalanceLabel, vacationBalanceLabel])}</div></section></div>`;
    } else if (currentTab === 'leaves') {
        const yearStart = `${selectedYear}-01-01`;
        const yearEnd = `${selectedYear}-12-31`;
        const years = (model.availableYears || [selectedYear]).filter(Number.isFinite);
        const countNaturalDays = (ev) => {
            const start = String(ev.fecha_inicio || '').slice(0, 10);
            const end = String(ev.fecha_fin || start || '').slice(0, 10);
            const clippedStart = start < yearStart ? yearStart : start;
            const clippedEnd = end > yearEnd ? yearEnd : end;
            if (!clippedStart || !clippedEnd || clippedEnd < clippedStart) return 0;
            return Math.max(1, Math.round((new Date(`${clippedEnd}T12:00:00`) - new Date(`${clippedStart}T12:00:00`)) / 86400000) + 1);
        };
        const leaveEventsYear = (model.yearLeavePermissionEvents || [])
            .filter(ev => countNaturalDays(ev) > 0)
            .slice()
            .sort((a, b) => String(a.fecha_inicio || '').localeCompare(String(b.fecha_inicio || '')));
        const leaveRows = leaveEventsYear.map(ev => {
            const days = countNaturalDays(ev);
            return {
                fecha: ev.fecha_inicio,
                main: `<strong>${escapeHtml(window.employeeProfileEventLabel(ev))}</strong> · ${escapeHtml(window.employeeProfileDateRangeLabel(ev.fecha_inicio, ev.fecha_fin || ev.fecha_inicio))}`,
                secondary: `${days} dia${days === 1 ? '' : 's'} naturales · ${escapeHtml(ev.observaciones || 'Sin observaciones')}`,
                badge: escapeHtml(ev.estado || 'activo')
            };
        });
        const totalDays = leaveEventsYear.reduce((acc, ev) => acc + countNaturalDays(ev), 0);
        const sickLeaveDays = model.periodKpis?.bajaIt || 0;
        const permissionDays = model.periodKpis?.permisos || 0;
        // Selector local removido visualmente, ahora se usa el global
        tabContent = `<section class="emp-card glass emp-year-card" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><div class="emp-year-header"><div><h3 style="margin:0 0 6px; font-size:0.9rem; font-weight:800;">Bajas / Permisos ${selectedYear}</h3><div class="emp-year-subtitle">Mostrando todo el año natural, del 01/01/${selectedYear} al 31/12/${selectedYear}.</div></div></div><div class="emp-leave-summary"><span><strong>${leaveEventsYear.length}</strong> registros</span><span><strong>${sickLeaveDays}</strong> dias de baja/IT</span><span><strong>${permissionDays}</strong> dias de permiso</span><span><strong>${totalDays}</strong> dias total</span></div>${renderRowsTable(leaveRows, `No hay bajas ni permisos registrados en ${selectedYear}.`)}</section>`;
    } else if (currentTab === 'changes') {
        const changeFilter = window._employeeProfileChangeFilter || 'all';
        const changeIdentityKeys = window.getEmployeeIdentityKeys(emp);
        const isChangeRequestedByProfile = (ev) => {
            const explicitRequester = ev?.payload?.solicitante || ev?.payload?.solicitado_por || ev?.solicitante || '';
            if (explicitRequester) {
                const canonicalRequester = window.resolveEmployeeCanonicalId(explicitRequester, window.empleadosGlobales || []);
                return changeIdentityKeys.has(window.normalizeId(canonicalRequester)) || changeIdentityKeys.has(window.normalizeId(explicitRequester));
            }
            return window.eventHasEmployeeIdentity(ev, changeIdentityKeys);
        };
        const visibleChangeEvents = model.cambioEvents.filter(ev => {
            if (changeFilter === 'requestedByEmployee') return isChangeRequestedByProfile(ev);
            if (changeFilter === 'requestedByOthers') return !isChangeRequestedByProfile(ev);
            return true;
        });
        const changeRows = visibleChangeEvents.map(ev => ({ fecha: ev.fecha_inicio, main: `<strong>${escapeHtml(window.employeeProfileEventLabel(ev))}</strong> · ${escapeHtml(window.employeeProfileDateRangeLabel(ev.fecha_inicio, ev.fecha_fin || ev.fecha_inicio))}`, secondary: `${escapeHtml(window.employeeProfileActorLabel(ev))} · ${escapeHtml(ev.observaciones || 'Sin observaciones')} · origen ${escapeHtml(window.employeeProfileReadableSource(ev))}`, badge: `${escapeHtml(ev.estado || 'activo')} 🔄` }));
        const changeSummary = model.changeSummary || { total: changeRows.length, requestedByEmployee: 0, requestedByOthers: 0, eventTotal: changeRows.length };
        const changeChip = (key, value, label) => `<button type="button" onclick="window.setEmployeeProfileChangeFilter('${key}')" style="border:1px solid ${changeFilter === key ? 'var(--accent)' : 'var(--border)'}; background:${changeFilter === key ? 'rgba(37,99,235,0.10)' : 'white'}; color:var(--text); border-radius:14px; padding:10px 14px; font-weight:800; cursor:pointer;"><strong style="font-size:1rem; margin-right:6px;">${value}</strong><span style="color:var(--text-dim);">${label}</span></button>`;
        const changeRegistryNote = changeSummary.eventTotal && changeSummary.eventTotal !== changeSummary.total
            ? changeChip('records', changeSummary.eventTotal, 'registros')
            : '';
        const changeSummaryHTML = `<div class="emp-leave-summary" style="margin-bottom:14px;">${changeChip('all', changeSummary.total, 'días con cambios')}${changeChip('requestedByEmployee', changeSummary.requestedByEmployee, `días solicitados por ${escapeHtml(emp.nombre || emp.id || 'el empleado')}`)}${changeChip('requestedByOthers', changeSummary.requestedByOthers, 'días solicitados por otros')}${changeRegistryNote}</div>`;
        tabContent = `<section class="emp-card glass emp-year-card" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><div class="emp-year-header"><div><h3 style="margin:0 0 6px; font-size:0.9rem; font-weight:800;">Cambios de turno ${selectedYear}</h3><div class="emp-year-subtitle">Mostrando todo el año natural, del 01/01/${selectedYear} al 31/12/${selectedYear}.</div></div></div>${changeSummaryHTML}${renderRowsTable(changeRows, `No hay cambios de turno registrados en ${selectedYear}.`)}</section>`;
    } else if (currentTab === 'substitutions') {
        const countSubstitutionDays = (ev) => {
            const start = String(ev.fecha_inicio || '').slice(0, 10);
            const end = String(ev.fecha_fin || start || '').slice(0, 10);
            if (!start || !end || end < start) return 0;
            return Math.max(1, Math.round((new Date(`${end}T12:00:00`) - new Date(`${start}T12:00:00`)) / 86400000) + 1);
        };
        const countUniqueSubstitutionDates = (eventsList) => {
            const dates = new Set();
            (eventsList || []).forEach(ev => {
                const start = String(ev.fecha_inicio || '').slice(0, 10);
                const end = String(ev.fecha_fin || start || '').slice(0, 10);
                const clippedStart = start < `${selectedYear}-01-01` ? `${selectedYear}-01-01` : start;
                const clippedEnd = end > `${selectedYear}-12-31` ? `${selectedYear}-12-31` : end;
                if (!clippedStart || !clippedEnd || clippedEnd < clippedStart) return;
                const curr = new Date(`${clippedStart}T12:00:00`);
                const last = new Date(`${clippedEnd}T12:00:00`);
                while (curr <= last) {
                    dates.add(window.isoDate(curr));
                    curr.setDate(curr.getDate() + 1);
                }
            });
            return dates.size;
        };
        const substitutionReasonKey = (ev) => {
            const tipo = window.normalizeTipo ? window.normalizeTipo(ev.tipo) : String(ev.tipo || '').toUpperCase();
            if (/VAC/.test(tipo)) return 'vacations';
            if (/BAJA|IT|PERM/.test(tipo)) return 'leaves';
            return 'others';
        };
        const countSubstitutionDaysByReason = (eventsList) => {
            const buckets = { vacations: new Set(), leaves: new Set(), others: new Set() };
            (eventsList || []).forEach(ev => {
                const start = String(ev.fecha_inicio || '').slice(0, 10);
                const end = String(ev.fecha_fin || start || '').slice(0, 10);
                const clippedStart = start < `${selectedYear}-01-01` ? `${selectedYear}-01-01` : start;
                const clippedEnd = end > `${selectedYear}-12-31` ? `${selectedYear}-12-31` : end;
                if (!clippedStart || !clippedEnd || clippedEnd < clippedStart) return;
                const bucket = buckets[substitutionReasonKey(ev)] || buckets.others;
                const curr = new Date(`${clippedStart}T12:00:00`);
                const last = new Date(`${clippedEnd}T12:00:00`);
                while (curr <= last) {
                    bucket.add(window.isoDate(curr));
                    curr.setDate(curr.getDate() + 1);
                }
            });
            return {
                vacations: buckets.vacations.size,
                leaves: buckets.leaves.size,
                others: buckets.others.size
            };
        };
        const countUniqueLeavePermissionDates = (eventsList) => {
            const dates = new Set();
            (eventsList || []).forEach(ev => {
                const tipo = window.normalizeTipo ? window.normalizeTipo(ev.tipo) : String(ev.tipo || '').toUpperCase();
                if (!/BAJA|IT|PERM/.test(tipo)) return;
                const start = String(ev.fecha_inicio || '').slice(0, 10);
                const end = String(ev.fecha_fin || start || '').slice(0, 10);
                const clippedStart = start < `${selectedYear}-01-01` ? `${selectedYear}-01-01` : start;
                const clippedEnd = end > `${selectedYear}-12-31` ? `${selectedYear}-12-31` : end;
                if (!clippedStart || !clippedEnd || clippedEnd < clippedStart) return;
                const curr = new Date(`${clippedStart}T12:00:00`);
                const last = new Date(`${clippedEnd}T12:00:00`);
                while (curr <= last) {
                    dates.add(window.isoDate(curr));
                    curr.setDate(curr.getDate() + 1);
                }
            });
            return dates.size;
        };
        const doneDays = countUniqueSubstitutionDates(model.substitutionsDone);
        const receivedDays = countUniqueSubstitutionDates(model.substitutionsReceived);
        const doneReasonDays = countSubstitutionDaysByReason(model.substitutionsDone);
        const receivedReasonDays = countSubstitutionDaysByReason(model.substitutionsReceived);
        const receivedLeaveTotalDays = countUniqueLeavePermissionDates(model.yearLeavePermissionEvents || []);
        const receivedLeaveUncoveredDays = Math.max(0, receivedLeaveTotalDays - receivedReasonDays.leaves);
        const receivedLeaveCoverageHTML = receivedLeaveTotalDays > 0
            ? `<span><strong>${receivedLeaveTotalDays}</strong> bajas/permisos total</span><span><strong>${receivedReasonDays.leaves}</strong> bajas/permisos cubiertos</span><span><strong>${receivedLeaveUncoveredDays}</strong> sin cubrir</span>`
            : '';
        const substitutionSummaryHTML = (eventsList, totalDays, reasonDays, extraHTML = '') => `<div class="emp-leave-summary" style="margin-bottom:14px;"><span><strong>${eventsList.length}</strong> registros</span><span><strong>${totalDays}</strong> dias cubiertos</span><span><strong>${reasonDays.vacations}</strong> vacaciones cubiertas</span><span><strong>${reasonDays.leaves}</strong> bajas/permisos cubiertos</span><span><strong>${reasonDays.others}</strong> otros</span>${extraHTML}</div>`;
        const doneSummaryHTML = substitutionSummaryHTML(model.substitutionsDone, doneDays, doneReasonDays);
        const receivedSummaryHTML = substitutionSummaryHTML(model.substitutionsReceived, receivedDays, receivedReasonDays, receivedLeaveCoverageHTML);
        const doneRows = model.substitutionsDone.map(ev => ({ fecha: ev.fecha_inicio, main: `<strong>${escapeHtml(window.employeeProfileEventLabel(ev))}</strong> · cubre a ${escapeHtml(window.getEmployeeLabel(ev.empleado_id) || 'No informado')}`, secondary: `${escapeHtml(window.employeeProfileDateRangeLabel(ev.fecha_inicio, ev.fecha_fin || ev.fecha_inicio))} · hotel ${escapeHtml(window.getEventoHotel ? window.getEventoHotel(ev) : (ev.hotel || ev.hotel_origen || ev.hotel_destino || emp.hotel || 'No informado'))}`, badge: escapeHtml(ev.id || ev.evento_id || 'sin id') }));
        const receivedRows = model.substitutionsReceived.map(ev => ({ fecha: ev.fecha_inicio, main: `<strong>${escapeHtml(window.employeeProfileEventLabel(ev))}</strong> · le cubre ${escapeHtml(window.getEmployeeLabel(ev.empleado_destino_id || ev.sustituto_id || ev.payload?.sustituto) || 'No informado')}`, secondary: `${escapeHtml(window.employeeProfileDateRangeLabel(ev.fecha_inicio, ev.fecha_fin || ev.fecha_inicio))} · motivo ${escapeHtml(ev.observaciones || 'Sin observaciones')}`, badge: escapeHtml(ev.id || ev.evento_id || 'sin id') }));
        tabContent = `<div style="display:grid; grid-template-columns:1fr 1fr; gap:18px;"><section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">Sustituciones realizadas</h3>${doneSummaryHTML}${renderRowsTable(doneRows, 'No ha realizado sustituciones en este periodo.')}</section><section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">Sustituciones recibidas</h3>${receivedSummaryHTML}${renderRowsTable(receivedRows, 'No ha recibido sustituciones en este periodo.')}</section></div>`;
    } else if (currentTab === 'reinforcements') {
        const refRows = model.explicitRefuerzoEvents.map(ev => ({ fecha: ev.fecha_inicio, main: `<strong>${escapeHtml(window.employeeProfileDateRangeLabel(ev.fecha_inicio, ev.fecha_fin || ev.fecha_inicio))}</strong> · ${escapeHtml(window.getEventoHotel ? window.getEventoHotel(ev) : (ev.hotel || ev.hotel_origen || ev.hotel_destino || emp.hotel || 'No informado'))}`, secondary: `Turno ${escapeHtml(ev.turno || ev.payload?.turno || 'No informado')} · origen ${escapeHtml(window.employeeProfileReadableSource(ev))}`, badge: escapeHtml(ev.id || ev.evento_id || 'sin id') }));
        tabContent = `<section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 14px; font-size:0.9rem; font-weight:800;">Refuerzos explícitos</h3>${renderRowsTable(refRows, 'No hay refuerzos explícitos para este empleado en el periodo.')}</section>`;
    } else if (currentTab === 'handover') {
        const activeCandidates = (window.empleadosGlobales || [])
            .filter(candidate => String(candidate.id || '') !== String(emp.id || '') && candidate.activo !== false)
            .sort((a, b) => String(a.nombre || a.id || '').localeCompare(String(b.nombre || b.id || '')));
        const candidateOptions = activeCandidates
            .map(candidate => `<option value="${escapeHtml(candidate.id)}">${escapeHtml(candidate.nombre || candidate.id)}${candidate.id_interno ? ` [${escapeHtml(candidate.id_interno)}]` : ''}</option>`)
            .join('');
        const todayValue = window.isoDate ? window.isoDate(new Date()) : new Date().toISOString().slice(0, 10);
        tabContent = `<section class="emp-card glass emp-year-card" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><div class="emp-year-header"><div><h3 style="margin:0 0 6px; font-size:0.9rem; font-weight:800;">Relevo de titular fijo</h3><div class="emp-year-subtitle">Cambia la titularidad desde una fecha. El hist&oacute;rico anterior del saliente no se modifica.</div></div></div><form class="emp-edit-form" onsubmit="window.previewEmployeeHandover(event)" style="margin-top:16px;"><label><span>Trabajador saliente</span><input type="text" value="${escapeHtml(emp.nombre || emp.id)}" readonly><small>Se marcar&aacute; baja empresa desde el d&iacute;a anterior.</small></label><label><span>Nuevo titular fijo</span><select id="emp-handover-target" required><option value="">Seleccionar trabajador</option>${candidateOptions}</select><small>Recibir&aacute; posici&oacute;n, hotel y turnos futuros.</small></label><label><span>Fecha efectiva</span><input id="emp-handover-date" type="date" value="${todayValue}" required><small>Desde este d&iacute;a se mueven los turnos al nuevo titular.</small></label><label><span>Hotel</span><input id="emp-handover-hotel" type="text" value="${escapeHtml(emp.hotel_id || emp.hotel || '')}" readonly><small>Se aplica a la l&iacute;nea de este hotel.</small></label><label class="span-2"><span>Motivo obligatorio</span><textarea id="emp-handover-reason" rows="3" maxlength="280" required placeholder="Ej. Baja empresa y relevo definitivo de plantilla fija..."></textarea></label><label class="span-2" style="display:flex; align-items:center; gap:10px; flex-direction:row;"><input id="emp-handover-overwrite" type="checkbox" style="width:auto;"><span style="font-weight:800;">Permitir sobrescribir turnos futuros que ya tenga el nuevo titular</span></label><div class="emp-edit-actions span-2"><span id="empHandoverStatus">Primero revisa el impacto antes de aplicar.</span><button type="submit" class="emp-save-btn"><i class="fas fa-magnifying-glass"></i> Revisar impacto</button><button type="button" class="emp-save-btn" onclick="window.applyEmployeeHandover(event)" style="background:#dc2626;"><i class="fas fa-user-check"></i> Aplicar relevo</button></div></form><div id="empHandoverPreview" style="margin-top:18px;"></div></section>`;    } else if (currentTab === 'history') {
        const historySummaryEvents = (model.yearGroupedEvents || model.groupedEvents || []);
        const historyFilter = window._employeeProfileHistoryFilter || 'all';
        const historyIdentityKeys = window.getEmployeeIdentityKeys(emp);
        const historyCategory = (ev) => {
            const tipo = String(ev.tipo || '').toUpperCase();
            const isAbsenceType = /VAC|BAJA|IT|PERM/.test(tipo);
            if (isAbsenceType && window.eventHasDestinationIdentity(ev, historyIdentityKeys)) return 'substitutions';
            if (/VAC/.test(tipo) && window.eventHasEmployeeIdentity(ev, historyIdentityKeys)) return 'vacations';
            if (/BAJA|IT|PERM/.test(tipo) && window.eventHasEmployeeIdentity(ev, historyIdentityKeys)) return 'absences';
            if (/CAMBIO|INTERCAMBIO/.test(tipo)) return 'changes';
            if (/SUSTITUCION|COBERTURA/.test(tipo)) return 'substitutions';
            if (/REFUERZO/.test(tipo)) return 'reinforcements';
            return 'others';
        };
        const historyYearStart = `${selectedYear}-01-01`;
        const historyYearEnd = `${selectedYear}-12-31`;
        const countHistoryDays = (ev) => {
            const start = String(ev.fecha_inicio || '').slice(0, 10);
            const end = String(ev.fecha_fin || start || '').slice(0, 10);
            const clippedStart = start < historyYearStart ? historyYearStart : start;
            const clippedEnd = end > historyYearEnd ? historyYearEnd : end;
            if (!clippedStart || !clippedEnd || clippedEnd < clippedStart) return 0;
            return Math.max(1, Math.round((new Date(`${clippedEnd}T12:00:00`) - new Date(`${clippedStart}T12:00:00`)) / 86400000) + 1);
        };
        const historyEventDates = (ev) => {
            const start = String(ev.fecha_inicio || '').slice(0, 10);
            const end = String(ev.fecha_fin || start || '').slice(0, 10);
            const clippedStart = start < historyYearStart ? historyYearStart : start;
            const clippedEnd = end > historyYearEnd ? historyYearEnd : end;
            if (!clippedStart || !clippedEnd || clippedEnd < clippedStart) return [];
            const dates = [];
            const curr = new Date(`${clippedStart}T12:00:00`);
            const last = new Date(`${clippedEnd}T12:00:00`);
            while (curr <= last) {
                dates.push(window.isoDate(curr));
                curr.setDate(curr.getDate() + 1);
            }
            return dates;
        };
        const historyDateSets = {
            total: new Set(),
            vacations: new Set(),
            absences: new Set(),
            changes: new Set(),
            substitutions: new Set(),
            reinforcements: new Set(),
            others: new Set()
        };
        historySummaryEvents.forEach(ev => {
            const category = historyCategory(ev);
            historyEventDates(ev).forEach(date => {
                historyDateSets.total.add(date);
                historyDateSets[category].add(date);
            });
        });
        const historyTotals = Object.fromEntries(Object.entries(historyDateSets).map(([key, set]) => [key, set.size]));
        const historyChip = (key, value, label) => `<button type="button" onclick="window.setEmployeeProfileHistoryFilter('${key}')" style="border:1px solid ${historyFilter === key ? 'var(--accent)' : 'var(--border)'}; background:${historyFilter === key ? 'rgba(37,99,235,0.10)' : 'white'}; color:var(--text); border-radius:14px; padding:10px 14px; font-weight:800; cursor:pointer;"><strong style="font-size:1rem; margin-right:6px;">${value}</strong><span style="color:var(--text-dim);">dias ${label}</span></button>`;
        const historySummaryHTML = `<div class="emp-leave-summary" style="margin-bottom:14px;">${historyChip('all', historyTotals.total, 'total')}${historyChip('vacations', historyTotals.vacations, 'vacaciones')}${historyChip('absences', historyTotals.absences, 'bajas/permisos')}${historyChip('changes', historyTotals.changes, 'cambios')}${historyChip('substitutions', historyTotals.substitutions, 'sustituciones')}${historyChip('reinforcements', historyTotals.reinforcements, 'refuerzos')}${historyTotals.others ? historyChip('others', historyTotals.others, 'otros') : ''}</div>`;
        const visibleHistoryEvents = historyFilter === 'all' ? historySummaryEvents : historySummaryEvents.filter(ev => historyCategory(ev) === historyFilter);
        const historyRowLabel = (ev) => {
            if (historyCategory(ev) === 'substitutions' && /VAC|BAJA|IT|PERM/.test(String(ev.tipo || '').toUpperCase())) return 'Sustitucion';
            return window.employeeProfileEventLabel(ev);
        };
        const historyRows = visibleHistoryEvents.slice().sort((a, b) => String(b.fecha_inicio || '').localeCompare(String(a.fecha_inicio || ''))).map(ev => ({ fecha: ev.fecha_inicio, main: `<strong>${escapeHtml(historyRowLabel(ev))}</strong> · ${escapeHtml(window.employeeProfileDateRangeLabel(ev.fecha_inicio, ev.fecha_fin || ev.fecha_inicio))}`, secondary: `${escapeHtml(window.employeeProfileActorLabel(ev))} · ${escapeHtml(ev.observaciones || 'Sin observaciones')} · origen ${escapeHtml(window.employeeProfileReadableSource(ev))}`, badge: escapeHtml(ev.estado || 'activo') }));
        tabContent = `<section class="emp-card glass emp-year-card" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><div class="emp-year-header"><div><h3 style="margin:0 0 6px; font-size:0.9rem; font-weight:800;">Historial ${selectedYear}</h3><div class="emp-year-subtitle">Mostrando todo el año natural, del 01/01/${selectedYear} al 31/12/${selectedYear}.</div></div></div>${historySummaryHTML}${renderRowsTable(historyRows, 'No hay histórico de eventos para este empleado en el año seleccionado.')}</section>`;
    }
    body.innerHTML = `<div class="employee-profile-container" style="padding:10px;">${headerHTML}${kpiHTML}${pendingTopDetailHTML}<div class="emp-content-area" style="min-height:400px;">${tabContent}</div><div style="margin-top:24px; padding-top:14px; border-top:1px solid var(--border); font-size:0.66rem; color:var(--text-dim); display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap;"><span>ID técnico: ${escapeHtml(emp.id || 'N/A')}</span><span>UUID: ${escapeHtml(emp.uuid || 'N/A')}</span><span>Tipo estructural: ${escapeHtml(model.structuralType || 'fijo')}</span></div></div>`;
    } catch (e) {
        console.error('[EMP PROFILE RENDER ERROR]', e);
        body.innerHTML = `<div class="employee-profile-container" style="padding:24px;"><section class="emp-card glass" style="padding:20px; border-radius:18px; border:1px solid var(--border);"><h3 style="margin:0 0 8px; font-size:0.95rem; font-weight:900; color:#dc2626;">No se pudo cargar la ficha</h3><div style="font-size:0.8rem; color:var(--text-dim); font-weight:700;">${escapeHtml(e.message || String(e))}</div></section></div>`;
    }
};

window._experimental_calculateCarryOver = (emp, groupedEvents, targetYear) => {
    if (!window.ENABLE_EXPERIMENTAL_VACATION_CARRYOVER) {
        return {
            ok: false,
            canCalculateCarryOver: false,
            reason: "FEATURE_DISABLED"
        };
    }

    // Función de diagnóstico aislada
    const result = {
        ok: false,
        targetYear,
        canCalculateCarryOver: false,
        reason: "MISSING_HISTORICAL_ENTITLEMENT_DATA",
        missingData: ["fecha_alta", "derecho_vacaciones_por_anio", "anio_aplicacion_ajuste"],
        currentYearCalculation: null
    };
    
    if (!emp || !groupedEvents) return result;
    
    const vacEvents = groupedEvents.filter(ev => {
        if (!/VAC|VACACIONES/i.test(String(ev.tipo || ''))) return false;
        if (typeof window.isTitularOfAbsence === 'function') return window.isTitularOfAbsence(ev, emp.id);
        return false;
    });
    
    const yearVacs = vacEvents.filter(ev => {
        const start = String(ev.fecha_inicio || '').slice(0,4);
        return start === String(targetYear);
    });
    
    let disfrutadas = 0;
    yearVacs.forEach(ev => {
        const s = new Date(ev.fecha_inicio + 'T12:00:00');
        const e = new Date((ev.fecha_fin || ev.fecha_inicio) + 'T12:00:00');
        disfrutadas += Math.max(1, Math.round((e - s) / 864e5) + 1);
    });
    
    const derechoAnual = Number(emp.vacaciones_anuales || 44);
    const ajuste = Number(emp.ajuste_vacaciones_dias || 0);
    
    result.currentYearCalculation = {
        derechoAnual,
        ajuste,
        planificadas: disfrutadas,
        disfrutadas,
        interrumpidas: 0,
        anuladas: 0
    };
    
    if (window.ENABLE_EXPERIMENTAL_VACATION_CARRYOVER) {
        console.log('[Experimental CarryOver Diagnostic]', result);
    }
    
    return result;
};

window.saveEmployeeRestAdjustmentInline = async (event) => {
    if (event?.preventDefault) event.preventDefault();
    const empId = window._employeeProfileId;
    const input = document.getElementById('emp-rest-adjustment');
    const reasonInput = document.getElementById('emp-rest-adjustment-reason');
    const status = document.getElementById('empRestAdjustmentStatus');
    const setStatus = (text, color = 'var(--text-dim)') => {
        if (!status) return;
        status.textContent = text;
        status.style.color = color;
    };

    if (!empId || !input) {
        setStatus('No se pudo guardar', '#dc2626');
        return;
    }

    const value = Number(input.value || 0);
    if (!Number.isFinite(value)) {
        setStatus('Valor no valido', '#dc2626');
        return;
    }
    const reason = String(reasonInput?.value || '').trim();
    if (reason.length < 6) {
        setStatus('Explica el motivo', '#dc2626');
        if (reasonInput) reasonInput.focus();
        return;
    }

    try {
        setStatus('Guardando...');
        const selectedYear = Number(window._employeeProfileYear || new Date(`${window._employeeProfileDate || window.isoDate(new Date())}T12:00:00`).getFullYear());
        const emp = (window.empleadosGlobales || []).find(e => String(e.id) === String(empId) || String(e.id_interno) === String(empId)) || { id: empId, nombre: empId };

        if (window.TurnosDB?.registrarAjusteDescanso) {
            await window.TurnosDB.registrarAjusteDescanso({
                empleadoId: empId,
                empleadoNombre: emp.nombre || empId,
                anio: selectedYear,
                valorNuevo: value,
                motivo: reason
            });
        } else {
            throw new Error('Registro seguro no disponible');
        }

        if (window.TurnosDB?.getEmpleados) {
            window.empleadosGlobales = await window.TurnosDB.getEmpleados();
        }
        if (window.TurnosDB?.fetchAjustesDescanso) {
            window._employeeRestAdjustmentLogs = await window.TurnosDB.fetchAjustesDescanso(empId, null, 100);
        }
        window._employeeProfileTab = 'summary';
        setStatus('Guardado', '#16a34a');
        window.renderEmployeeProfile();
    } catch (e) {
        console.error('[REST ADJUSTMENT SAVE ERROR]', e);
        setStatus('Error al guardar', '#dc2626');
    }
};

window.getEmployeeHandoverFormData = () => {
    const salienteId = window._employeeProfileId;
    return {
        salienteId,
        entranteId: document.getElementById('emp-handover-target')?.value || '',
        fechaEfectiva: document.getElementById('emp-handover-date')?.value || '',
        hotel: document.getElementById('emp-handover-hotel')?.value || null,
        motivo: document.getElementById('emp-handover-reason')?.value?.trim() || '',
        overwriteConflicts: Boolean(document.getElementById('emp-handover-overwrite')?.checked)
    };
};

window.renderEmployeeHandoverPreview = (preview) => {
    const target = document.getElementById('empHandoverPreview');
    if (!target || !preview) return;
    const conflictRows = (preview.conflictos || []).slice(0, 8).map(conflict => `
        <div style="display:grid; grid-template-columns:110px 1fr 1fr; gap:10px; align-items:center; padding:10px 12px; border:1px solid var(--border); border-radius:12px; background:white;">
            <strong>${escapeHtml(window.fmtDateLegacy ? window.fmtDateLegacy(conflict.fecha) : conflict.fecha)}</strong>
            <span>Saliente: ${escapeHtml(conflict.turno_saliente || '-')}</span>
            <span>Entrante: ${escapeHtml(conflict.turno_entrante || '-')}</span>
        </div>
    `).join('');
    target.innerHTML = `
        <section class="emp-card glass" style="padding:16px; border-radius:16px; border:1px solid ${preview.conflictos?.length ? 'rgba(220,38,38,.28)' : 'var(--border)'}; background:${preview.conflictos?.length ? 'rgba(254,242,242,.55)' : 'white'};">
            <h3 style="margin:0 0 12px; font-size:0.86rem; font-weight:900;">Impacto del relevo</h3>
            <div style="display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:10px; margin-bottom:12px;">
                ${window.renderEmployeeProfileField(['Saliente', preview.saliente?.nombre || preview.saliente?.id || '-'])}
                ${window.renderEmployeeProfileField(['Entrante', preview.entrante?.nombre || preview.entrante?.id || '-'])}
                ${window.renderEmployeeProfileField(['Turnos futuros a mover', preview.turnosMovibles || 0])}
                ${window.renderEmployeeProfileField(['Posici&oacute;n heredada', preview.posicionAnterior ?? '-'])}
            </div>
            <div style="font-size:0.78rem; font-weight:800; color:${preview.conflictos?.length ? '#b91c1c' : 'var(--text-dim)'};">
                ${preview.conflictos?.length ? `Hay ${preview.conflictos.length} conflicto(s): el nuevo titular ya tiene turno en esas fechas.` : 'Sin conflictos de turnos futuros para el nuevo titular.'}
            </div>
            ${conflictRows ? `<div style="display:grid; gap:8px; margin-top:12px;">${conflictRows}</div>` : ''}
        </section>
    `;
};

window.previewEmployeeHandover = async (event) => {
    if (event?.preventDefault) event.preventDefault();
    const status = document.getElementById('empHandoverStatus');
    const setStatus = (text, color = 'var(--text-dim)') => {
        if (!status) return;
        status.textContent = text;
        status.style.color = color;
    };
    const data = window.getEmployeeHandoverFormData();
    if (!data.entranteId || !data.fechaEfectiva) {
        setStatus('Selecciona trabajador entrante y fecha.', '#dc2626');
        return;
    }
    try {
        setStatus('Revisando impacto...');
        const preview = await window.TurnosDB.previewRelevoTitular(data);
        window._employeeHandoverPreview = preview;
        window.renderEmployeeHandoverPreview(preview);
        setStatus(preview.conflictos?.length ? 'Revisa los conflictos antes de aplicar.' : 'Impacto revisado. Puedes aplicar el relevo.', preview.conflictos?.length ? '#dc2626' : '#16a34a');
    } catch (err) {
        console.error('[EMP HANDOVER PREVIEW ERROR]', err);
        setStatus('Error al revisar: ' + err.message, '#dc2626');
    }
};

window.applyEmployeeHandover = async (event) => {
    if (event?.preventDefault) event.preventDefault();
    const status = document.getElementById('empHandoverStatus');
    const setStatus = (text, color = 'var(--text-dim)') => {
        if (!status) return;
        status.textContent = text;
        status.style.color = color;
    };
    const data = window.getEmployeeHandoverFormData();
    if (data.motivo.length < 6) {
        setStatus('El motivo es obligatorio.', '#dc2626');
        document.getElementById('emp-handover-reason')?.focus();
        return;
    }
    if (!window._employeeHandoverPreview || window._employeeHandoverPreview.fechaEfectiva !== data.fechaEfectiva || String(window._employeeHandoverPreview.entrante?.id || '') !== String(data.entranteId)) {
        setStatus('Revisa el impacto antes de aplicar.', '#dc2626');
        return;
    }
    const conflicts = window._employeeHandoverPreview.conflictos || [];
    if (conflicts.length > 0 && !data.overwriteConflicts) {
        setStatus('Hay conflictos. Marca la casilla para sobrescribir o cambia el entrante.', '#dc2626');
        return;
    }
    const ok = confirm(`Aplicar relevo desde ${data.fechaEfectiva}?\n\nSe moveran ${window._employeeHandoverPreview.turnosMovibles || 0} turnos futuros y el saliente quedara de baja empresa.`);
    if (!ok) return;
    try {
        setStatus('Aplicando relevo...');
        const result = await window.TurnosDB.aplicarRelevoTitular(data);
        window._employeeHandoverPreview = result;
        window.renderEmployeeHandoverPreview(result);
        if (window.invalidatePreviewSnapshotCache) window.invalidatePreviewSnapshotCache('relevo titular fijo');
        window.empleadosGlobales = await window.TurnosDB.getEmpleados();
        if (window.populateEmployees) await window.populateEmployees();
        setStatus(`Relevo aplicado. Turnos movidos: ${result.turnosMovidos || 0}.`, '#16a34a');
        await window.openEmpDrawer(result.entrante?.id || data.entranteId);
        window._employeeProfileTab = 'summary';
        window.renderEmployeeProfile();
    } catch (err) {
        console.error('[EMP HANDOVER APPLY ERROR]', err);
        setStatus('Error al aplicar: ' + err.message, '#dc2626');
    }
};

window.saveEmployeeProfileInline = async (event) => {
    if (event?.preventDefault) event.preventDefault();
    const empId = window._employeeProfileId;
    const status = document.getElementById('empProfileSaveStatus');
    const setStatus = (text, cls = '') => {
        if (!status) return;
        status.textContent = text;
        status.className = cls;
    };
    if (!empId) {
        setStatus('No hay empleado seleccionado.', 'error');
        return;
    }

    const estado = $('#edit-emp-estado')?.value || 'Activo';
    const hotel = $('#edit-emp-hotel')?.value || '';
    const tipo = $('#edit-emp-tipo')?.value || 'fijo';
    const rol = $('#edit-emp-rol')?.value || 'titular';
    const hotelesAsignados = Array.from(document.querySelectorAll('input[name="edit-emp-hoteles"]:checked')).map(input => input.value);
    if (hotel && !hotelesAsignados.includes(hotel)) hotelesAsignados.unshift(hotel);
    const isReducedSupport = ['apoyo', 'ocasional'].includes(String(tipo).toLowerCase());
    const rawFechaBajaEdit = $('#edit-emp-fecha-baja')?.value?.trim() || null;
    const rawMotivoBajaEdit = rawFechaBajaEdit ? ($('#edit-emp-motivo-baja')?.value?.trim() || null) : null;

    const payload = {
        id: empId,
        nombre: $('#edit-emp-nombre')?.value?.trim() || empId,
        email: $('#edit-emp-email')?.value?.trim() || null,
        telefono: $('#edit-emp-telefono')?.value?.trim() || null,
        hotel,
        hotel_id: hotel,
        hoteles_asignados: hotelesAsignados,
        puesto: $('#edit-emp-puesto')?.value?.trim() || null,
        categoria: $('#edit-emp-puesto')?.value?.trim() || null,
        tipo: tipo,
        tipo_personal: tipo,
        contrato: tipo,
        rol,
        rol_operativo: rol,
        estado: estado,
        estado_empresa: estado,
        activo: estado === 'Activo',
        fecha_baja: rawFechaBajaEdit,
        motivo_baja: rawMotivoBajaEdit,
        vacaciones_anuales: isReducedSupport ? null : Number(document.getElementById('edit-emp-vac-anuales')?.value || 44),
        ajuste_vacaciones_dias: isReducedSupport ? 0 : Number(document.getElementById('edit-emp-vac-ajuste')?.value || 0),
        observaciones: $('#edit-emp-observaciones')?.value?.trim() || null
    };
    if (isReducedSupport) {
        payload.ajuste_descansos_dias = 0;
        payload.ajuste_descansos_motivo = 'No computa descansos por tipo de personal';
    }

    try {
        setStatus('Guardando cambios...', 'pending');
        await window.TurnosDB.upsertEmpleado(payload);
        window.empleadosGlobales = await window.TurnosDB.getEmpleados();
        setStatus('Cambios guardados. ID protegido sin modificar.', 'saved');
        if (window.populateEmployees) await window.populateEmployees();
        window._employeeProfileTab = 'profile';
        window.renderEmployeeProfile();
    } catch (e) {
        console.error('[EMP PROFILE SAVE ERROR]', e);
        setStatus('Error al guardar: ' + e.message, 'error');
    }
};

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    setTimeout(window.renderDashboard, 1000);
    if (window.TurnosDB?.initRealtime) window.TurnosDB.initRealtime();
    
    // Polling de badges cada 30s (más el tiempo real si está activo)
    window.updateSidebarBadges();
    setInterval(window.updateSidebarBadges, 30000);
});

// INTEGRITY CHECK
console.log("[Admin] Validando carga v13.3...");
["isoDate", "switchSection", "loadAdminExcelSourceRows", "populateEmployees", "renderDashboard", "renderRequests"].forEach(fn => {
    if (typeof window[fn] !== "function") console.error("[Admin ERROR] window." + fn + " no está definida.");
});

window.cancelVacationGroup = async (idx) => {
    const p = (window._visibleVacationPeriods || [])[idx];
    if (!p) return;
    
    const count = p.ids ? p.ids.length : 1;
    const msg = count > 1 
        ? `Vas a anular ${p.days} días de vacaciones de ${p.empId} del ${window.fmtDateLegacy(p.start)} al ${window.fmtDateLegacy(p.end)}. ¿Continuar?`
        : `¿Anular las vacaciones de ${p.empId}?`;
        
    if (!confirm(msg)) return;
    
    try {
        const ids = p.ids || [p.id];
        for (const id of ids) {
            await window.TurnosDB.anularEvento(id);
        }
        await window.renderVacations();
    } catch (e) { alert('Error: ' + e.message); }
};

window.manageBajaGroup = async (id, ids) => {
    if (ids && ids.length > 1) {
        if (confirm(`Este periodo consta de ${ids.length} eventos diarios agrupados. ¿Deseas gestionar el periodo completo?\n\n(Pulsa Cancelar si prefieres gestionar solo el día inicial)`)) {
            // Por ahora, como no hay edición masiva, abrimos el primero pero avisamos
            window._editingGroupIds = ids;
        }
    }
    window.editBajaPeriod(id);
};

window.diagnoseOperationalOrder = (hotel, weekStart) => {
    const model = Object.values(window._previewPuestosModels || {}).find(m => m.hotel === hotel);
    if (!model) {
        console.warn("[DIAGNOSTIC] No hay modelo activo para", hotel);
        return;
    }

    const firstDate = model.dates[0] || weekStart;
    const baseRows = model.puestos.map(p => ({
        puestoOrden: p.rowIndex,
        titularBase: p.excelLabel,
        origenOrden: 'V9 Excel Map'
    }));

    const operationalRows = model.getEmployees().map(emp => ({
        puestoOrden: emp.puestoOrden,
        ocupanteVisible: emp.nombre,
        titularBase: emp.titularOriginal || emp.nombre,
        motivo: emp.isVacante ? 'Vacante' : (emp.isSustitucion ? 'Sustitucion' : (emp.isRefuerzo ? 'Refuerzo' : 'Titular Base')),
        origenOrden: 'Operativo Herencia'
    }));

    console.group('[DIAGNOSTICO OPERATIVO: ' + hotel + ' ' + firstDate + ']');
    console.log('--- baseRows ---');
    console.table(baseRows);
    console.log('--- operationalRows ---');
    console.table(operationalRows);
    console.groupEnd();
};



window.goToRiskPreview = (hotel, weekStart) => {
    console.log('[NAV_DASHBOARD_PREVIEW]', { hotel, weekStart });
    // 1. Cambiar a la sección de Vista Previa
    if (window.switchSection) window.switchSection('preview');
    
    // 2. Esperar a que el DOM se actualice
    setTimeout(() => {
        const hotelSelect = document.getElementById('prevHotel');
        
        if (hotelSelect) {
            hotelSelect.value = hotel;
            hotelSelect.dispatchEvent(new Event('change'));
        }
        
        if (window.DateManager) {
            window.DateManager.state.currentDate = weekStart;
            window.DateManager.state.view = 'weekly';
            window.DateManager.syncAndRender();
        } else {
            const dateInput = document.getElementById('datePicker');
            if (dateInput && dateInput._flatpickr) {
                dateInput._flatpickr.setDate(weekStart, true);
            }
            if (window.renderPreview) {
                window.renderPreview();
            }
        }
    }, 150);
};

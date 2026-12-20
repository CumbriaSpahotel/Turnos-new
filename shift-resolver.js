/* shift-resolver.js
 * MOTOR ÚNICO DE RESOLUCIÓN DE TURNOS
 * v5.0 - Estabilización Estructural
 */

console.log("[ShiftResolver] Iniciando carga v5.0...");

(function () {
    const _cache = new Map();

    // --- 1. NORMALIZACIÓN CENTRALIZADA ---

    window.normalizeId = (value) => {
        if (!value) return '';
        return String(value)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim()
            .replace(/\s+/g, ' ')
            .toLowerCase();
    };

    window.normalizePersonKey = window.normalizePersonKey || ((nombre) => {
        if (nombre === null || nombre === undefined) return '';
        let s = String(nombre);
        s = s.replace(/<[^>]*>/g, ' ');
        s = s.replace(/[\u00A0\u202F]/g, ' ');
        s = s.replace(/[\u200B-\u200D\uFEFF]/g, '');
        s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        s = s.replace(/\s+/g, ' ').trim().toLowerCase();
        return s;
    });

    window.isPlaceholderId = (id) => {
        if (!id) return true;
        const norm = window.normalizeId(id);
        return norm.includes('vacante') || 
               norm.includes('placeholder') || 
               norm.includes('sin asignar') || 
               norm.includes('---') ||
               norm.includes('___');
    };

    window.getEmployeeStructuralType = (emp, evalDate = null) => {
        if (!emp) return 'fijo';

        const idNorm = window.normalizeId(emp.id || emp.nombre || '');
        if (!idNorm || idNorm.includes('vacante') || idNorm.includes('placeholder') || idNorm.includes('sin asignar') || idNorm.includes('---') || emp.isVacante === true || emp.placeholder === true) return 'placeholder';
        if (window.TurnosRules?.isEmployeeTerminated ? window.TurnosRules.isEmployeeTerminated(emp, evalDate) : (emp.activo === false || window.normalizeId(emp.estado_empresa || emp.estado || '').includes('baja'))) return 'baja_empresa';

        if (emp.tipo_trabajador === 'apoyo' || emp.es_apoyo === true || emp.apoyo === true) return 'apoyo';
        if (emp.occasional === true || emp.eventual === true) return 'ocasional';

        const text = [
            emp.tipo_personal,
            emp.tipo,
            emp.contrato,
            emp.categoria,
            emp.tags
        ].filter(Boolean).join(' ');

        const normalizedText = window.normalizeId(text);
        if (/temporada|seasonal|campana/.test(normalizedText)) return 'temporada';
        if (/apoyo|personal de apoyo/.test(normalizedText)) return 'apoyo';
        if (/ocasional|eventual|trabajador ocasional/.test(normalizedText)) return 'ocasional';
        if (/placeholder|vacante/.test(normalizedText)) return 'placeholder';
        if (/baja_empresa|inactivo/.test(normalizedText)) return 'baja_empresa';
        return 'fijo';
    };

    window.isEmpleadoOcasionalOApoyo = (emp) => {
        if (!emp) return false;
        const normName = String(emp.nombre || emp.displayName || emp.id || '').toLowerCase().trim();
                const normId = String(emp.id || emp.empleadoId || emp.employee_id || emp.id_interno || '').toLowerCase().trim();
                if (normName === 'diana' || normId === 'diana' || normId === 'emp-0009') return false;
                if (normName === 'natalio' || normId === 'natalio' || normId === 'emp-0006') return false;
                if (emp.excludeCounters) return true;
        const structuralType = window.getEmployeeStructuralType(emp);
        return structuralType === 'apoyo' || structuralType === 'ocasional';
    };

    window.shouldShowEmployeeCounters = (emp, row) => {
        if (!emp) return true;
        const isSupport = window.isEmpleadoOcasionalOApoyo?.(emp) || (row && row.excludeCounters === true);
        const hasOperationalData = (row) => {
            if (!row) return false;
            if (row.esCoberturaAusencia || row.titular_cubierto || row.sustituyeA || row.origen === 'sustitucion') return true;
            if (row.dias) {
                return Object.values(row.dias).some(d => d.titular_cubierto || d.origen === 'sustitucion' || d.origen === 'vacaciones');
            }
            if (row.cells) {
                return row.cells.some(c => c.titular || c.sustituyeA || c.tipo === 'VAC' || c.origen === 'sustitucion');
            }
            return false;
        };
        const isOperationalCover = hasOperationalData(row);
        if (isOperationalCover) return true;
        if (isSupport) return false;
        return true;
    };

    window.normalizeDate = (value) => {
        if (!value) return '';
        if (value instanceof Date) {
            const y = value.getFullYear();
            const m = String(value.getMonth() + 1).padStart(2, '0');
            const d = String(value.getDate()).padStart(2, '0');
            return `${y}-${m}-${d}`;
        }
        const s = String(value).trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
        const dmyMatch = s.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{2,4})$/);
        if (dmyMatch) {
            const day   = dmyMatch[1].padStart(2, '0');
            const month = dmyMatch[2].padStart(2, '0');
            let   year  = dmyMatch[3];
            if (year.length === 2) year = (Number(year) > 50 ? '19' : '20') + year;
            return `${year}-${month}-${day}`;
        }
        const MESES = { ene:1,feb:2,mar:3,abr:4,may:5,jun:6,jul:7,ago:8,sep:9,oct:10,nov:11,dic:12 };
        const mesMatch = s.match(/^(\d{1,2})[/\-](\w{3})[/\-](\d{2,4})$/i);
        if (mesMatch) {
            const day   = mesMatch[1].padStart(2, '0');
            const mKey  = mesMatch[2].toLowerCase().slice(0, 3);
            const mNum  = MESES[mKey];
            let   year  = mesMatch[3];
            if (year.length === 2) year = (Number(year) > 50 ? '19' : '20') + year;
            if (mNum) return `${year}-${String(mNum).padStart(2,'0')}-${day}`;
        }
        return s.split(/[T ]/)[0];
    };

    window.normalizeTipo = (value) => {
        const v = String(value || '')
            .replace(/[^\x00-\x7F]/g, '')
            .trim()
            .toUpperCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, '_')
            .replace(/_+$/, '');
        
        if (v.startsWith('VAC')) return 'VAC'; 
        if (v.includes('INTERRUP')) return 'INTERRUPCION_VAC';
        if (v.includes('BAJA_EMPRESA') || v.includes('CESE')) return 'BAJA_EMPRESA';
        if (v.includes('BAJA') || v.includes('IT') || v.includes('INCAPACIDAD') || v.startsWith('BM')) return 'BAJA';

        if (v.startsWith('PERM')) return 'PERM'; 
        if (v === 'CT' || v === 'CAMBIO_TURNO' || v === 'CAMBIO_DE_TURNO' || v === 'CAMBIO_DE_TURNOS') return 'CAMBIO_TURNO';
        if (v === 'INTERCAMBIO' || v === 'INTERCAMBIO_TURNO' || v === 'INTERCAMBIO_DE_TURNO' || v === 'INTERCAMBIO_DE_TURNOS') return 'INTERCAMBIO_TURNO';
        if (v.includes('INTERCAMBIO')) return 'INTERCAMBIO_TURNO';
        if (v.includes('CAMBIO')) return 'CAMBIO_TURNO';
        if (v.includes('SUSTITU')) return 'SUSTITUCION';
        if (v.includes('COBERTU')) return 'COBERTURA';
        return v;
    };

    window.normalizeEstado = (value) => {
        const v = String(value || '').trim().toLowerCase();
        if (!v) return 'activo';
        if (['anulado', 'anulada', 'rechazado', 'rechazada', 'cancelado', 'cancelada', 'denegado', 'denegada'].includes(v)) return 'anulado';
        if (['finalizado', 'finalizada', 'completado', 'completada', 'ok', 'aprobado', 'aprobada', 'activo'].includes(v)) return 'activo';
        return 'activo';
    };

    window.eventoAplicaEnFecha = (evento, fecha) => {
        const f = window.normalizeDate(fecha);
        const fi = window.normalizeDate(evento.fecha_inicio || evento.desde || evento.fecha);
        const ff = window.normalizeDate(evento.fecha_fin || evento.hasta || evento.fecha_inicio || evento.fecha);
        if (!fi) return false;
        return f >= fi && f <= ff;
    };

    window.getEventoHotel = (evento = {}) => {
        const tipo = String(evento.tipo || '').toUpperCase();
        if (tipo === 'CAMBIO_HOTEL' || tipo === 'TRASLADO_HOTEL') {
            return evento.hotel_destino || evento.hotel || evento.hotel_id || evento.hotel_origen || '';
        }
        return evento.hotel || evento.hotel_id || evento.hotel_origen || evento.hotel_destino ||
            evento.payload?.hotel || evento.payload?.hotel_id || evento.payload?.hotel_origen || '';
    };

    window.eventoPerteneceAHotel = (evento, hotel) => {
        const eventHotel = window.normalizeId(window.getEventoHotel(evento));
        if (!eventHotel) return true;
        const rowHotel = window.normalizeId(hotel);
        if (!rowHotel) return true; 
        const matches = eventHotel === rowHotel;
        if (!matches && window.DEBUG_MODE === true) {
            console.warn('[MATCH HOTEL DESCARTADO]', { eventHotel, rowHotel, evento });
        }
        return matches;
    };

    const KNOWN_SHIFT_VALUES = new Set([
        'm', 't', 'n', 'd', 'p', 'x', 'c',
        'manana', 'mañana', 'tarde', 'noche', 'descanso', 'partido', 'turno partido', 'refuerzo', 'libre', 'vacaciones', 'baja',
        '¿?', '?', '—', '-', 'null', 'undefined', 'desconocido', ''
    ]);

    window.isKnownShiftOrPlaceholder = (val) => {
        if (!val || typeof val !== 'string') return false;
        const clean = val.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return KNOWN_SHIFT_VALUES.has(clean) || clean === '' || clean === '¿?' || clean === '?';
    };

    window.getEventOriginCandidates = (evento = {}) => {
        const p = evento.payload || {};
        const tipo = String(evento.tipo || '').toUpperCase();
        const esCambio = ['CAMBIO_TURNO', 'CT', 'INTERCAMBIO_TURNO', 'INTERCAMBIO', 'CAMBIO', 'CAMBIO_PUNTUAL'].some(t => tipo.includes(t));
        return [
            evento.empleado_id, evento.empleado_a_id, evento.origen_id,
            evento.empleado, evento.empleado_nombre, evento.nombre,
            evento.titular, evento.titular_id, evento.id_empleado, evento.solicitante,
            esCambio ? null : evento.origen,
            evento.participante_a, p.empleado_id, p.solicitante,
            p.solicitante_id, p.titular, p.titular_id,
            esCambio ? null : p.origen
        ].filter(c => c && !window.isKnownShiftOrPlaceholder(c));
    };

    window.getEventOriginRaw = (evento = {}) => window.getEventOriginCandidates(evento)[0] || '';

    window.getEventDestinationCandidates = (evento = {}) => {
        const p = evento.payload || {};
        const tipo = String(evento.tipo || '').toUpperCase();
        const esCambio = ['CAMBIO_TURNO', 'CT', 'INTERCAMBIO_TURNO', 'INTERCAMBIO', 'CAMBIO', 'CAMBIO_PUNTUAL'].some(t => tipo.includes(t));
        return [
            evento.empleado_destino_id, evento.empleado_b_id, evento.destino_id,
            esCambio ? null : evento.destino,
            evento.sustituto_id, evento.empleado_destino, evento.empleado_destino_nombre,
            evento.sustituto, evento.sustituto_nombre, evento.participante_b,
            evento.companero, evento['compañero'], evento.participante_destino, evento.destinatario,
            p.empleado_destino_id, p.empleado_b_id, p.destino_id,
            esCambio ? null : p.destino,
            p.sustituto_id, p.empleado_destino, p.empleado_destino_nombre,
            p.sustituto, p.sustituto_nombre, p.participante_b, p.participante_destino,
            p.companero, p['compa\u00f1ero'], p.companero_id, p.destinatario, p.destinatario_id
        ].filter(c => c && !window.isKnownShiftOrPlaceholder(c));
    };

    window.getEventDestinationRaw = (evento = {}) => window.getEventDestinationCandidates(evento)[0] || '';

    /**
     * [NUEVO] Unificación de la normalización de eventos de cambio/intercambio.
     * Asegura que siempre se obtenga un origen y destino coherente, priorizando nombres reales sobre '¿?'.
     */
    window.normalizeCambioEvento = (ev) => {
        if (!ev) return null;
        const originCandidates = window.getEventOriginCandidates ? window.getEventOriginCandidates(ev) : [ev.empleado_id];
        const destinationCandidates = window.getEventDestinationCandidates ? window.getEventDestinationCandidates(ev) : [ev.empleado_destino_id];
        
        // Filtro para evitar placeholders como "¿?" si existe una alternativa real
        const filterPlaceholder = (list) => list.find(c => c && !['¿?', '?', 'DESCONOCIDO', 'NULL', 'UNDEFINED'].includes(String(c).trim().toUpperCase()));
        
        const rawOrigin = filterPlaceholder(originCandidates) || originCandidates[0] || '';
        const rawDestination = filterPlaceholder(destinationCandidates) || destinationCandidates[0] || '';

        const normalized = {
            id: ev.id,
            fecha: window.normalizeDate ? window.normalizeDate(ev.fecha_inicio || ev.fecha) : (ev.fecha_inicio || ev.fecha || ''),
            hotel: window.getEventoHotel ? window.getEventoHotel(ev) : (ev.hotel || ev.hotel_id || ''),
            tipo: window.normalizeTipo ? window.normalizeTipo(ev.tipo) : String(ev.tipo || '').toUpperCase(),
            estado: window.normalizeEstado ? window.normalizeEstado(ev.estado) : String(ev.estado || '').toLowerCase(),
            origen: rawOrigin,
            destino: rawDestination,
            idOrig: window.normalizeId ? window.normalizeId(rawOrigin) : String(rawOrigin).toLowerCase().trim(),
            idDest: window.normalizeId ? window.normalizeId(rawDestination) : String(rawDestination).toLowerCase().trim(),
            turnoOrigen: (window.fixMojibake || (v=>v))(ev.turno_original || ev.turno_origen || ev.turno_solicitado || ev.payload?.turno_original || ev.payload?.turno_origen || ev.payload?.turno_solicitado || ev.payload?.origen),
            turnoDestino: (window.fixMojibake || (v=>v))(ev.turno_nuevo || ev.turno_destino || ev.payload?.turno_nuevo || ev.payload?.turno_destino || ev.payload?.destino)
        };

        if (
            normalized.fecha === '2026-10-21' &&
            window.normalizePersonKey(normalized.hotel) === window.normalizePersonKey('Sercotel Guadiana') &&
            window.normalizePersonKey(normalized.origen) === 'dani'
        ) {
            console.log(`[EVENTO_NORMALIZADO_TARGET]
fecha=${normalized.fecha}
hotel=${normalized.hotel}
origen=${normalized.origen}
destino=${normalized.destino}
turnoOrigen=${normalized.turnoOrigen}
turnoDestino=${normalized.turnoDestino}
estado=${normalized.estado}
tipo=${normalized.tipo}`);
        }
        return normalized;
    };

    window.ShiftResolver = window.ShiftResolver || {};

    window.ShiftResolver.getCanonicalEmployeeId = (employeeOrId, context = {}) => {
        if (employeeOrId === null || employeeOrId === undefined || employeeOrId === '') {
            return null;
        }
        let idRaw = '';
        if (typeof employeeOrId === 'object') {
            idRaw = employeeOrId.id || employeeOrId.employee_id || employeeOrId.empleado_id || employeeOrId.nombre || '';
        } else {
            idRaw = String(employeeOrId).trim();
        }
        if (!idRaw) return null;
        if (window.isKnownShiftOrPlaceholder && window.isKnownShiftOrPlaceholder(idRaw)) return null;
        
        const norm = window.normalizeId ? window.normalizeId(idRaw) : idRaw.toLowerCase().trim();
        if (!norm || norm === '-' || norm === '—') return null;
        if (window.isKnownShiftOrPlaceholder && window.isKnownShiftOrPlaceholder(norm)) return null;

        // 2. Resolve via context.resolveId
        if (context.resolveId) {
            const res = context.resolveId(norm);
            if (res) return window.normalizeId ? window.normalizeId(res) : res.toLowerCase().trim();
        }

        // 3. Resolve via baseIndex.aliasesEmpleado
        const baseIndex = context.baseIndex || (context.aliasesEmpleado ? context : null);
        if (baseIndex && baseIndex.aliasesEmpleado) {
            if (baseIndex.aliasesEmpleado.has(norm)) {
                const canonicalVal = baseIndex.aliasesEmpleado.get(norm);
                return window.normalizeId ? window.normalizeId(canonicalVal) : canonicalVal.toLowerCase().trim();
            }
        }

        // 4. Resolve via global employees array (exact match)
        const employees = context.getEmployees ? context.getEmployees() : (window.empleadosGlobales || []);
        if (employees && employees.length > 0) {
            const normId = (val) => {
                if (!val) return '';
                return window.normalizeId ? window.normalizeId(val) : String(val).toLowerCase().trim();
            };
            const found = employees.find(e => 
                normId(e.id) === norm || 
                normId(e.nombre) === norm || 
                normId(e.id_interno) === norm
            );
            if (found) return normId(found.id);
            
            // If employees list is loaded but no match is found:
            if (norm.startsWith('emp-') || norm.startsWith('vacante-') || norm.startsWith('placeholder-')) {
                return norm;
            }
            
            if (!window.isKnownShiftOrPlaceholder || !window.isKnownShiftOrPlaceholder(norm)) {
                console.warn('[IDENTITY_RESOLUTION_FAILED] Unknown employee identity raw:', idRaw, 'normalized:', norm);
            }
            return null;
        }

        // If employees list is NOT loaded yet, fallback to norm if it looks like an ID
        if (norm.startsWith('emp-') || norm.startsWith('vacante-') || norm.startsWith('placeholder-')) {
            return norm;
        }
        
        return null;
    };

    window.ShiftResolver.createIdentityContext = (opts = {}) => {
        const baseIndex = opts.baseIndex || (opts.aliasesEmpleado ? opts : null);
        const employees = opts.employees || null;
        return {
            baseIndex,
            getEmployees: () => employees || window.empleadosGlobales || []
        };
    };

    window.ShiftResolver.isTitularOfAbsence = (evento, empleadoId, context = {}) => {
        const uCtx = window.ShiftResolver.createIdentityContext(context.baseIndex || context);
        const targetCanonical = window.ShiftResolver.getCanonicalEmployeeId(empleadoId, uCtx);
        if (!targetCanonical) return false;
        
        const candidatosTitular = window.getEventOriginCandidates(evento);
        return candidatosTitular.some(c => {
            const cCanonical = window.ShiftResolver.getCanonicalEmployeeId(c, uCtx);
            return cCanonical === targetCanonical;
        });
    };

    window.ShiftResolver.eventoPerteneceAEmpleado = (evento, empleadoId, context = {}) => {
        const uCtx = window.ShiftResolver.createIdentityContext(context.baseIndex || context);
        const targetCanonical = window.ShiftResolver.getCanonicalEmployeeId(empleadoId, uCtx);
        if (!targetCanonical) return false;
        if (context.hotel && !window.eventoPerteneceAHotel(evento, context.hotel)) return false;
        
        const strippedTarget = targetCanonical.replace(/^(vacante|placeholder)-?/, '');
        
        const candidatosTitular = window.getEventOriginCandidates(evento);
        const candidatosDestino = window.getEventDestinationCandidates(evento);
        const candidatos = [...new Set([...candidatosTitular, ...candidatosDestino])];
        
        return candidatos.some(c => {
            const cCanonical = window.ShiftResolver.getCanonicalEmployeeId(c, uCtx);
            const strippedC = cCanonical ? cCanonical.replace(/^(vacante|placeholder)-?/, '') : '';
            return cCanonical === targetCanonical || strippedC === strippedTarget;
        });
    };

    window.isTitularOfAbsence = (...args) => window.ShiftResolver.isTitularOfAbsence(...args);
    window.eventoPerteneceAEmpleado = (...args) => window.ShiftResolver.eventoPerteneceAEmpleado(...args);

    window.getOtroEmpleadoDelCambio = (evento, empleadoId, context = {}) => {
        const uCtx = window.ShiftResolver.createIdentityContext(context.baseIndex || context);
        const targetCanonical = window.ShiftResolver.getCanonicalEmployeeId(empleadoId, uCtx);
        if (!targetCanonical) return '';

        const candidatosA = window.getEventOriginCandidates(evento);
        const candidatosB = window.getEventDestinationCandidates(evento);
        
        const isA = candidatosA.some(c => window.ShiftResolver.getCanonicalEmployeeId(c, uCtx) === targetCanonical);
        const isB = candidatosB.some(c => window.ShiftResolver.getCanonicalEmployeeId(c, uCtx) === targetCanonical);
        
        if (isA) return candidatosB[0] || '';
        if (isB) return candidatosA[0] || '';
        return '';
    };

    window.getTurnoBaseDeEmpleado = (empleadoId, fecha, baseIndex) => {
        if (!baseIndex || !baseIndex.porEmpleadoFecha) return null;
        const normId = window.normalizeId(empleadoId);
        const date = window.normalizeDate(fecha);
        const canonicalId = (window.ShiftResolver?.getCanonicalEmployeeId ? window.ShiftResolver.getCanonicalEmployeeId(empleadoId, { baseIndex }) : null) || normId;

        const tryGet = (id) => {
            if (!id) return null;
            const k = `${window.normalizeId(id)}_${date}`;
            if (baseIndex.porEmpleadoFecha.has(k)) {
                const val = baseIndex.porEmpleadoFecha.get(k);
                if (val === null || val === undefined || String(val).trim() === '') return '—';
                const v = String(val).trim().toUpperCase();
                if (v === 'D' || v === 'DESCANSO') return 'D';
                return val;
            }
            return null;
        };

        if (baseIndex.ausenciaSustitucionMap) {
            let titularIdReal = null;
            baseIndex.ausenciaSustitucionMap.forEach((coberturas, normSust) => {
                if (titularIdReal) return;
                if (normSust === normId || normSust === canonicalId) {
                    const cob = coberturas.find(c => date >= c.fi && date <= c.ff);
                    if (cob) titularIdReal = cob.titularId;
                }
            });
            if (titularIdReal) {
                const titularNorm = window.normalizeId(titularIdReal);
                const valTitular = tryGet(titularNorm);
                if (valTitular !== null) return valTitular;
            }
        }

        // 1. Probar primero con el ID canónico de BD (ej. emp-0018)
        let res = tryGet(canonicalId);
        if (res !== null) return res;

        // 2. Probar con el ID crudo (ej. elena)
        res = tryGet(normId);
        if (res !== null) return res;

        // 3. Probar con alias en ambas direcciones
        if (baseIndex.aliasesEmpleado) {
            const alias1 = baseIndex.aliasesEmpleado.get(normId);
            if (alias1) {
                res = tryGet(alias1);
                if (res !== null) return res;
            }
            const alias2 = baseIndex.aliasesEmpleado.get(canonicalId);
            if (alias2) {
                res = tryGet(alias2);
                if (res !== null) return res;
            }
        }
        return null;
    };

    window.getTurnoOperativoBase = (empleadoId, fecha, context = {}) => {
        const baseIndex = context.baseIndex || context;
        if (baseIndex && typeof window.getTurnoBaseDeEmpleado === 'function') {
            const dbTurno = window.getTurnoBaseDeEmpleado(empleadoId, fecha, baseIndex);
            if (dbTurno !== null && dbTurno !== undefined) {
                return dbTurno;
            }
        }
        if (context.turnoBase !== undefined && context.turnoBase !== null) {
            return context.turnoBase;
        }
        const events = context.eventos || [];
        const empIdNorm = window.normalizeId(empleadoId);
        const date = window.normalizeDate(fecha);

        // REGLA MAESTRA V12.8: Evitar recursividad infinita al resolver bases operativas
        if (context._isResolvingRecursive) {
            return window.getTurnoBaseDeEmpleado(empleadoId, fecha, baseIndex);
        }

        // Si el motor de resolución está disponible, lo usamos para obtener el estado "pre-cambio"
        // Esto permite que los sustitutos de vacaciones/baja tengan un turno válido para intercambios
        // incluso si el titular no está correctamente indexado en el Excel base.
        if (window.resolveEmployeeDay) {
            try {
                const res = window.resolveEmployeeDay({
                    empleadoId: empIdNorm,
                    fecha: date,
                    eventos: events,
                    baseIndex: baseIndex,
                    hotel: context.hotel || '',
                    skipChanges: true, 
                    _isResolvingRecursive: true
                });
                if (res && res.turno && res.turno !== '—') return res.turno;
            } catch (e) {
                if (window.DEBUG_MODE) console.warn('[ShiftResolver] Fallo en resolveEmployeeDay recursivo:', e);
            }
        }

        const turno = window.getTurnoBaseDeEmpleado(empIdNorm, date, baseIndex);
        return (turno === null || turno === undefined || String(turno).trim() === '' || turno === '—') ? null : turno;
    };

    window.getOperationalOccupant = (empId, date, events, hotel, context = {}) => {
        const normId = window.normalizeId(empId);
        if (!normId) return null;
        const maps = context.baseIndex || context;
        if (maps.operationalOccupantByOriginalEmployeeId) {
            const dayMap = maps.operationalOccupantByOriginalEmployeeId.get(date);
            if (dayMap && dayMap.has(normId)) {
                const sustId = dayMap.get(normId);
                return window.getOperationalOccupant(sustId, date, events, hotel, context);
            }
            return normId;
        }
        const ev = events.find(e => 
            window.normalizeEstado(e.estado) !== 'anulado' &&
            window.eventoAplicaEnFecha(e, date) &&
            window.isTitularOfAbsence(e, normId, context) &&
            (['VAC', 'BAJA', 'PERMISO', 'PERM', 'FORMACION', 'IT', 'SUSTITUCION', 'COBERTURA'].includes(window.normalizeTipo(e.tipo)) || window.isOtraAusencia(e)) &&
            (window.getEventDestinationRaw(e))
        );
        if (ev) {
            const sustId = window.normalizeId(window.getEventDestinationRaw(ev));
            if (sustId && sustId !== normId) {
                return window.getOperationalOccupant(sustId, date, events, hotel, context);
            }
        }
        return normId;
    };

    window.isOtraAusencia = ev => window.normalizeTipo(ev?.tipo) === 'OTRO' && ev?.payload?.tipo_modulo === 'bajas_permisos';

    const PRIORITY_RANK = {
        INTERRUPCION_VAC: 0,
        BAJA: 1,
        IT: 1,
        PERMISO: 2,
        PERM: 2,
        VAC: 3,
        FORMACION: 4,
        SUSTITUCION: 5,
        COBERTURA: 5,
        INTERCAMBIO_TURNO: 6,
        CAMBIO_TURNO: 7,
        CT: 7
    };

    const canonicalShiftToken = (value) => {
        const raw = String(value || '').trim();
        if (!raw) return '';
        return raw.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z]/g, '');
    };

    window.isValidShiftValue = (value) => {
        const t = canonicalShiftToken(value);
        return ["M", "T", "N", "D", "P", "TP", "MANANA", "MAANA", "TARDE", "TURNOPARTIDO", "NOCHE", "DESCANSO"].includes(t);
    };

    window.isInvalidLegacyChangeValue = (value) => {
        const t = String(value || "").trim().toUpperCase();
        return ["CT", "CAMBIO", "CAMBIO_TURNO", "INTERCAMBIO", "INTERCAMBIO_TURNO"].includes(t);
    };

    window.normalizeShiftValue = (value) => {
        if (window.TurnosRules && window.TurnosRules.isEmptyShift && window.TurnosRules.isEmptyShift(value)) return null;
        const t = canonicalShiftToken(value);
        if (!t || t === '-') return null;
        if (t === "M" || t === "MANANA" || t === "MAANA") return "M";
        if (t === "T" || t === "TARDE") return "T";
        if (t === "P" || t === "TP" || t === "TURNOPARTIDO") return "TP";
        if (t === "N" || t === "NOCHE") return "N";
        if (t === "D" || t === "DESCANSO") return "D";
        return null;
    };

    window.resolveEmployeeDay = ({ empleado = null, empleadoId, fecha, eventos = [], baseIndex = {}, hotel = '', skipChanges = false, _isResolvingRecursive = false, turnoBase = null }) => {
        const empId = window.normalizeId(empleadoId);
        const date = window.normalizeDate(fecha);
        const context = { baseIndex, eventos, hotel, _isResolvingRecursive, turnoBase };
        const isDiagTarget = empId === 'proximamente' || empId === 'dani' || empId === '¿?' || empId === '?';

        const result = {
            empleadoId: empId,
            fecha: date,
            turno: window.getTurnoOperativoBase(empId, date, context) || '—',
            turnoBase: (turnoBase !== undefined && turnoBase !== null) ? turnoBase : window.getTurnoBaseDeEmpleado(empId, date, baseIndex),
            incidencia: null,
            cambio: false,
            intercambio: false,
            sustituyeA: null,
            sustituidoPor: null,
            incidenciaCubierta: null,
            origen: 'BASE',
            icon: '',
            icons: [],
            ausenciaSuprimida: null,
            interrupcionVacId: null,
            tipoAusenciaCubierta: null,
            turnoOrigenEmpleadoId: null,
            turnoOrigenEventoId: null,
            trazabilidad: []
        };


        const titularesSubstituidos = [];
        eventos.forEach(ev => {
            if (window.normalizeEstado(ev.estado) === 'anulado') return;
            if (!window.eventoAplicaEnFecha(ev, date)) return;
            const destId = window.normalizeId(window.getEventDestinationRaw(ev));
            if (destId === empId) {
                const tId = window.normalizeId(window.getEventOriginRaw(ev));
                if (tId && tId !== empId) titularesSubstituidos.push(tId);
            }
        });

        // PLACEHOLDER_ALIAS: La fila '¿?' es el ocupante operativo del slot 'Proximamente'
        // Cuando el destino de un INTERCAMBIO es 'Proximamente' (u otro nombre no-placeholder),
        // esa fila '¿?' DEBE recibir el intercambio como destino.
        const isPlaceholderRow = empId === '¿?' || empId === '?';
        const eventosActivos = eventos.filter(ev => {
            if (window.normalizeEstado(ev.estado) === 'anulado') return false;
            if (!window.eventoAplicaEnFecha(ev, date)) return false;
            if (window.eventoPerteneceAEmpleado(ev, empId, context)) return true;
            const tipo = window.normalizeTipo(ev.tipo);
            if (['INTERCAMBIO_TURNO', 'CAMBIO_TURNO', 'CT'].includes(tipo)) {
                // Caso sustituto: el evento pertenece a un titular que esta cubierto por este empleado
                if (titularesSubstituidos.some(tId => window.eventoPerteneceAEmpleado(ev, tId, context))) return true;
                // Caso placeholder: la fila '¿?' recibe intercambios cuyo destino es un nombre no-placeholder
                if (isPlaceholderRow) {
                    const destCandidates = window.getEventDestinationCandidates(ev).map(window.normalizeId);
                    const destHasNonPlaceholder = destCandidates.some(d => d && d !== '¿?' && d !== '?' && d !== '' && d !== 'null' && d !== 'undefined');
                    if (destHasNonPlaceholder && window.eventoPerteneceAHotel(ev, hotel)) return true;
                }
            }
            return false;
        });

        eventosActivos.sort((a, b) => (PRIORITY_RANK[window.normalizeTipo(a.tipo)] || 99) - (PRIORITY_RANK[window.normalizeTipo(b.tipo)] || 99));

        // 1. Verificar si existe INTERRUPCION_VAC para el empleado en esta fecha
        const interrupcionActiva = eventosActivos.find(ev => 
            window.normalizeTipo(ev.tipo) === 'INTERRUPCION_VAC' && 
            window.eventoPerteneceAEmpleado(ev, empId, context) &&
            window.eventoAplicaEnFecha(ev, date)
        );

        let ausenciaSuprimida = null;
        if (interrupcionActiva) {
            const vacId = interrupcionActiva.vacaciones_evento_id || interrupcionActiva.payload?.vacaciones_evento_id;
            ausenciaSuprimida = { tipo: 'VAC', eventoId: vacId };
        }

        for (const ev of eventosActivos) {
            // Si este evento es la vacacion suprimida, lo ignoramos
            if (ausenciaSuprimida && ev.id === ausenciaSuprimida.eventoId) continue;

            const tipo = window.normalizeTipo(ev.tipo);
            
            if (isDiagTarget && (tipo === 'INTERCAMBIO_TURNO' || tipo === 'CAMBIO_TURNO')) {
                console.log(`[DEBUG_INTERCAMBIO_EVENTO_RECIBIDO] emp=${empId} fecha=${date}`, {
                    id: ev.id,
                    tipo,
                    estado: ev.estado,
                    solicitante: ev.empleado_id,
                    companero: ev.empleado_destino_id,
                    turno_orig: ev.turno_original || ev.payload?.origen,
                    turno_dest: ev.turno_nuevo || ev.payload?.destino,
                    hotel_orig: ev.hotel_origen,
                    hotel_dest: ev.hotel_destino
                });
            }

            if ((['VAC', 'BAJA', 'PERMISO', 'PERM', 'FORMACION', 'FORM'].includes(tipo) || window.isOtraAusencia(ev)) && window.isTitularOfAbsence(ev, empId, context)) {
                result.incidencia = tipo;
                result.turno = null;
                result.origen = tipo;
                result.icon = window.getTurnoIcon(tipo);
                result.icons = [result.icon];
                const sustId = window.normalizeId(window.getEventDestinationRaw(ev));
                if (sustId && sustId !== empId) result.sustituidoPor = sustId;
                break;
            }

            if ((['VAC', 'BAJA', 'PERMISO', 'PERM', 'SUSTITUCION', 'COBERTURA'].includes(tipo) || window.isOtraAusencia(ev)) && !window.isTitularOfAbsence(ev, empId, context)) {
                const tId = window.normalizeId(window.getEventOriginRaw(ev));
                result.sustituyeA = tId;
                result.incidenciaCubierta = tipo;
                result.absenceType = tipo;
                result.isCoverageMarker = true;
                result.origen = tipo;
                const coverTurno = window.getTurnoBaseDeEmpleado(tId, date, baseIndex) || '—';
                const coverShift = window.normalizeShiftValue(coverTurno);
                if (turnoBase && (String(turnoBase).includes('/') || String(turnoBase).includes('+') || String(turnoBase).toLowerCase().includes('mn'))) {
                    result.turno = turnoBase;
                } else if (ev.payload?.doble_turno && turnoBase && coverTurno) {
                    result.turno = `${turnoBase}/${coverTurno}`;
                } else if (turnoBase && turnoBase !== '—') {
                    result.turno = turnoBase;
                } else {
                    result.turno = coverTurno;
                }
                
                // REGLA 📌 V12.8: Solo para Baja o Permiso. NO para Vacaciones.
                const motivoReal = window.normalizeTipo(ev.payload?.incidencia_cubierta || ev.payload?.motivo || tipo);
                const esBajaOPermiso = ['BAJA', 'PERM', 'IT'].includes(motivoReal);
                const esTrabajo = coverShift && coverShift !== 'D' && coverShift !== 'VAC';

                if (esBajaOPermiso && esTrabajo) {
                    result.icon = '\u{1F4CC}';
                    result.icons = [...new Set([...(result.icons || []), '\u{1F4CC}'])];
                }
                continue;
            }

            if (skipChanges && ['INTERCAMBIO_TURNO', 'CAMBIO_TURNO', 'CT'].includes(tipo)) continue;

            if (['INTERCAMBIO_TURNO', 'CAMBIO_TURNO', 'CT'].includes(tipo)) {
                const normEv = window.normalizeCambioEvento(ev);
                if (!normEv) continue;

                const requestedA = normEv.idOrig;
                const requestedB = normEv.idDest;
                const resolvedA = window.getOperationalOccupant(requestedA, date, eventos, hotel, { baseIndex });
                const resolvedB = window.getOperationalOccupant(requestedB, date, eventos, hotel, { baseIndex });
                
                // FIX V13.34: Si la resolución operativa colapsa a la misma persona (ej. titular ausente y sustituto involucrados),
                // priorizamos las identidades solicitadas para que el marcador 🔄 se aplique a ambos correctamente.
                const finalA = (resolvedA === resolvedB && requestedA !== requestedB) ? requestedA : resolvedA;
                const finalB = (resolvedA === resolvedB && requestedA !== requestedB) ? requestedB : resolvedB;

                const getAliasOrId = (id) => {
                    const norm = window.normalizeId(id);
                    return (baseIndex && baseIndex.aliasesEmpleado) ? (baseIndex.aliasesEmpleado.get(norm) || norm) : norm;
                };

                const aliasEmp = getAliasOrId(empId);
                const aliasStripped = getAliasOrId(empId.replace(/^(vacante|placeholder)-?/, ''));
                const aliasA = getAliasOrId(finalA);
                const aliasB = getAliasOrId(finalB);

                const isOrigin = aliasEmp === aliasA || aliasStripped === aliasA;
                // Alias: la fila '¿?' actua como 'Proximamente' si ese es el destino del intercambio
                const isPlaceholder = empId === '¿?' || empId === '?';
                const isDestinationByAlias = isPlaceholder && finalB && !['¿?', '?', '', 'null', 'undefined'].includes(finalB);
                const isDestination = aliasEmp === aliasB || aliasStripped === aliasB || isDestinationByAlias;
                const tOrigRaw = normEv.turnoOrigen;
                const tDestRaw = normEv.turnoDestino;
                const hasValidOriginShift = window.isValidShiftValue(tOrigRaw);
                const hasValidDestinationShift = window.isValidShiftValue(tDestRaw);

                if (isDiagTarget) {
                    console.log(`[ShiftResolver_DEBUG] Intercambio ev=${ev.id} fecha=${date}`, {
                        requestedA, requestedB, resolvedA, resolvedB, finalA, finalB,
                        tOrigRaw, tDestRaw, hasValidOriginShift, hasValidDestinationShift
                    });
                }

                if (tipo === 'INTERCAMBIO_TURNO' && !requestedB) continue;
                if (tipo === 'CAMBIO_TURNO' && !requestedB && !hasValidDestinationShift) continue;

                if (isOrigin || isDestination) {
                    if (tipo === 'CAMBIO_TURNO' && !requestedB) {
                        if (!isOrigin || !hasValidDestinationShift) continue;
                        const currentCode = window.normalizeShiftValue(result.turno);
                        const originalCode = window.normalizeShiftValue(tOrigRaw);
                        if (hasValidOriginShift && currentCode && originalCode !== currentCode) continue;
                        result.turno = tDestRaw;
                        result.cambio = true;
                        result.intercambio = false;
                        result.icon = '\u{1F504}';
                        result.icons = ['\u{1F504}'];
                        result.origen = tipo;
                        continue;
                    }

                    if (!requestedB || !hasValidOriginShift || !hasValidDestinationShift) {
                        if (isDiagTarget) console.warn(`[ShiftResolver] ${tipo} descartado por falta de datos:`, { requestedB, hasValidOriginShift, hasValidDestinationShift });
                        continue;
                    }

                    const isLegacyCT = window.isInvalidLegacyChangeValue(tOrigRaw) || window.isInvalidLegacyChangeValue(tDestRaw);
                    const tOpA = (isOrigin ? result.turno : window.getTurnoOperativoBase(requestedA, date, { baseIndex, eventos, hotel })) || '—';
                    const tOpB = (isDestination ? result.turno : window.getTurnoOperativoBase(requestedB, date, { baseIndex, eventos, hotel })) || '—';
                    
                    const eventOrigCode = window.normalizeShiftValue(tOrigRaw);
                    const eventDestCode = window.normalizeShiftValue(tDestRaw);
                    const baseOrigCode = window.normalizeShiftValue(tOpA);
                    const baseDestCode = window.normalizeShiftValue(tOpB);
                    const hasComparableEvent = Boolean(eventOrigCode && eventDestCode);
                    
                    // Coherence check: If base is empty, we don't treat it as incoherent if the event has a value
                    // REGLA OPERATIVA: Los intercambios con sustitutos mandan sobre el Excel base
                    const isIncoherente = hasComparableEvent && (
                        (baseOrigCode && baseOrigCode !== '—' && eventOrigCode !== baseOrigCode) || 
                        (baseDestCode && baseDestCode !== '—' && eventDestCode !== baseDestCode)
                    );

                    let finalTurnoOrigen = tDestRaw;
                    let finalTurnoDestino = tOrigRaw;

                    if (!window.isValidShiftValue(tOrigRaw) || !window.isValidShiftValue(tDestRaw) || isLegacyCT) {
                        finalTurnoOrigen = tOpB;
                        finalTurnoDestino = tOpA;
                    }

                    // SONNET_INTERCAMBIO_APLICADO_OCTUBRE log obligatorio
                    if (isDiagTarget && date === '2026-10-21' && (window.normalizePersonKey(normEv.origen) === 'dani' || window.normalizePersonKey(normEv.destino) === 'proximamente')) {
                        console.log('[SONNET_INTERCAMBIO_APLICADO_OCTUBRE]\nfecha=' + date + '\norigen=' + normEv.origen + '\ndestino=' + normEv.destino + '\nDani_antes=' + (isOrigin ? tOpA : (isDestination ? tOpB : 'N/A')) + '\nProximamente_antes=' + (isDestination ? tOpB : (isOrigin ? tOpA : 'N/A')) + '\nDani_despues=' + (isOrigin ? finalTurnoOrigen : 'N/A') + '\nProximamente_despues=' + (isDestination ? finalTurnoDestino : 'N/A'));
                    }
                    // === LOGS DE INTERCAMBIO OBLIGATORIOS ===
                    if (isDiagTarget) {
                        const _empName = isOrigin ? normEv.origen : (isDestination ? normEv.destino : empId);
                        const _turnoAntes = isOrigin ? tOpA : tOpB;
                        const _turnoDespues = isOrigin ? finalTurnoOrigen : finalTurnoDestino;
                        const _role = isOrigin ? 'ORIGEN' : 'DESTINO';
                        console.log('[INTERCAMBIO_BEFORE_TARGET]\nfecha=' + date + '\norigen=' + normEv.origen + '\ndestino=' + normEv.destino + '\norigenKey=' + requestedA + '\ndestinoKey=' + requestedB + '\nturnoOrigenAntes=' + tOpA + '\nturnoDestinoAntes=' + tOpB);
                        if (isOrigin) console.log('[INTERCAMBIO_WRITE_ORIGEN_TARGET]\nempleado=' + normEv.origen + '\nvalorEscrito=' + finalTurnoOrigen + '\nintercambio=true\nmarker=\u{1F504}');
                        if (isDestination) console.log('[INTERCAMBIO_WRITE_DESTINO_TARGET]\nempleado=' + normEv.destino + '\nempId=' + empId + '\nvalorEscrito=' + finalTurnoDestino + '\nintercambio=true\nmarker=\u{1F504}');
                    }

                    result.turno = isOrigin ? finalTurnoOrigen : finalTurnoDestino;
                    result.cambio = true;
                    result.intercambio = true;
                    result.icon = '\u{1F504}';
                    result.icons = [...new Set([...(result.icons || []), '\u{1F504}'])];
                    result.origen = tipo;
                    if (isDiagTarget) { console.log('[INTERCAMBIO_AFTER_TARGET]\\nfecha=' + date + '\\n' + (isOrigin ? normEv.origen : normEv.destino) + '=' + result.turno + ' \u{1F504}\\nempId=' + empId + '\\nrole=' + (isOrigin ? 'ORIGEN' : 'DESTINO')); }
                    if ((window.normalizeDate(date) === '2026-10-21') && (window.normalizePersonKey(normEv.origen) === 'dani' || window.normalizePersonKey(normEv.destino) === 'proximamente')) {
                        const htmlLabel = window.renderTurnoContent ? window.renderTurnoContent(result.turno, result) : String(result.turno || '');
                        if (isOrigin) console.log(`[SONNET_RENDER_FINAL_OCTUBRE] Dani_2026_10_21=${result.turno} 🔄 htmlDani=${htmlLabel}`);
                        if (isDestination) console.log(`[SONNET_RENDER_FINAL_OCTUBRE] Proximamente_2026_10_21=${result.turno} 🔄 htmlProximamente=${htmlLabel}`);
                    }
                }
            }
        }
        
        // 3. Resultado Final: si hay interrupcion, sobrescribimos
        if (interrupcionActiva) {
            const snap = interrupcionActiva.payload?.turnoSnapshot;
            if (snap && snap.turno) {
                result.turno = snap.turno;
                result.turnoBase = snap.turno;
                result.incidencia = null; // Anula la posible incidencia de "VAC"
                result.origen = 'INTERRUPCION_VAC';
                result.tipoAusenciaCubierta = snap.tipoAusenciaCubierta || 'BAJA';
                result.sustituyeA = snap.empleadoAusenteId;
                result.turnoOrigenEmpleadoId = snap.empleadoOrigenTurnoId;
                result.turnoOrigenEventoId = snap.eventoOrigenTurnoId;
                result.ausenciaSuprimida = ausenciaSuprimida;
                result.interrupcionVacId = interrupcionActiva.id;
                
                const vacId = interrupcionActiva.vacaciones_evento_id || interrupcionActiva.payload?.vacaciones_evento_id;
                const incId = interrupcionActiva.incidencia_origen_id || interrupcionActiva.payload?.incidencia_origen_id;
                result.trazabilidad = [vacId, incId].filter(Boolean);

                // Eliminar el icono de vacaciones 🏖️ de la lista de iconos, ya que la vacación está suspendida
                if (result.icons && result.icons.includes('\u{1F3D6}\u{FE0F}')) {
                    result.icons = result.icons.filter(i => i !== '\u{1F3D6}\u{FE0F}');
                    if (result.icon === '\u{1F3D6}\u{FE0F}') result.icon = null;
                }

                // Si la ausencia cubierta es una baja o permiso, aplicar el icono de sustituto 📌
                const esBajaOPermiso = ['BAJA', 'PERM', 'IT'].includes(result.tipoAusenciaCubierta);
                const coverShift = window.normalizeShiftValue(result.turno);
                const esTrabajo = coverShift && coverShift !== 'D' && coverShift !== 'VAC';
                
                if (esBajaOPermiso && esTrabajo) {
                    result.icon = '\u{1F4CC}';
                    result.icons = [...new Set([...(result.icons || []), '\u{1F4CC}'])];
                }
            }
        }

        result.turnoFinal = result.turno;
        result.isModified = result.cambio;
        result.isAbsence = !!result.incidencia;
        result.estadoFinal = result.incidencia || (result.turno === 'D' ? 'DESCANSO' : 'NORMAL');
        result.sourceReason = result.incidencia ? `EVENTO_${result.origen}` : (result.turnoBase ? 'BASE_PLANNING' : 'SIN_TURNO');
        result.coversEmployeeId = result.sustituyeA;
        result.coveredByEmployeeId = result.sustituidoPor;
        result.coveredType = result.incidenciaCubierta;
        result.rol = result.sustituyeA ? 'sustituto' : 'titular';
        result.cubierto_por = result.sustituidoPor;
        
        // Propagar horario personalizado si está definido en eventos
        const activeEv = eventosActivos && eventosActivos.length ? eventosActivos[0] : null;
        result.horario = activeEv?.payload?.horario || activeEv?.horario || null;

        if (result.turno === 'CT' || window.isInvalidLegacyChangeValue(result.turno)) {
            result.turno = result.turnoBase || '—';
            result.isModified = false;
        }
        if (result.turno && result.turno !== '—' && result.turno !== 'D') {
            result.isAbsence = false;
        }

        const normTarget = window.normalizeId ? window.normalizeId(empId) : String(empId || '').toLowerCase().trim();
        const allEmps = (context.empleadosGlobales || window.empleadosGlobales || context.empleados || []);
        const empProfile = empleado || allEmps.find(e => {
            if (!e) return false;
            const nid = window.normalizeId ? window.normalizeId(e.id) : String(e.id || '').toLowerCase().trim();
            const nname = window.normalizeId ? window.normalizeId(e.nombre) : String(e.nombre || '').toLowerCase().trim();
            const ninterno = window.normalizeId ? window.normalizeId(e.id_interno) : String(e.id_interno || '').toLowerCase().trim();
            return (nid && nid === normTarget) || (nname && nname === normTarget) || (ninterno && ninterno === normTarget);
        });

        const isTerminatedOnDate = window.TurnosRules?.isEmployeeTerminated ? window.TurnosRules.isEmployeeTerminated(empProfile, date) : false;
        if (isTerminatedOnDate) {
            result.turno = '—';
            result.turnoBase = null;
            result.turnoFinal = '—';
            result.incidencia = null;
            result.estadoFinal = 'SIN_TURNO';
            result.sourceReason = 'BAJA_EMPRESA';
            result.esBajaEmpresa = true;
            result.isAbsence = false;
            result.isConflict = false;
            result.isModified = false;
            result.icon = '';
            result.icons = [];
        }

        return result;
    };

    window.buildIndices = (employees = [], events = [], baseRows = []) => {
        const baseIndex = { porEmpleadoFecha: new Map(), porHotelFecha: new Map(), aliasesEmpleado: new Map() };
        const eventIndex = { porEmpleadoFecha: new Map(), porFecha: new Map(), porHotelFecha: new Map() };
        employees.forEach(emp => {
            const id = window.normalizeId(emp.id);
            if (!id) return;
            [emp.id, emp.nombre, emp.id_interno, emp.uuid].filter(Boolean).forEach(alias => {
                baseIndex.aliasesEmpleado.set(window.normalizeId(alias), id);
            });
        });
        baseRows.forEach(row => {
            const rawId = window.normalizeId(row.empleadoId || row.empleado_id);
            const empId = baseIndex.aliasesEmpleado.get(rawId) || rawId;
            const date = window.normalizeDate(row.fecha);
            if (empId && date) baseIndex.porEmpleadoFecha.set(`${empId}_${date}`, row.turno);
        });
        events.forEach(ev => {
            if (window.normalizeEstado(ev.estado) === 'anulado') return;
            const date = window.normalizeDate(ev.fecha_inicio || ev.fecha);
            if (!eventIndex.porFecha.has(date)) eventIndex.porFecha.set(date, []);
            eventIndex.porFecha.get(date).push(ev);
        });
        return { baseIndex, eventIndex };
    };

    window.cleanTurnoLabel = (value) => {
        if (value === null || value === undefined || value === '') return '—';
        let s = String(value).trim();
        s = s.replaceAll('Mañana', 'Mañana').replaceAll('Formación', 'Formación').replaceAll('Permiso', 'Permiso');
        const up = s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '');
        const MAP = {
            'M': 'Mañana', 'MANANA': 'Mañana', 'T': 'Tarde', 'TARDE': 'Tarde', 'P': 'Turno Partido', 'PARTIDO': 'Turno Partido', 'N': 'Noche', 'NOCHE': 'Noche',
            'D': 'Descanso', 'DESCANSO': 'Descanso', 'VAC': 'Vacaciones', 'VACACIONES': 'Vacaciones',
            'BAJA': 'Baja', 'PERMISO': 'Permiso', 'FORMACION': 'Formación', '-': '—', '': '—'
        };
        return MAP[up] || s || '—';
    };

    window.getTurnoIcon = (turno, flags = {}) => {
        if (!turno) return '';
        const up = String(turno).toUpperCase().replace(/[^\x00-\x7F]/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '');
        if (up.startsWith('VAC')) return '🏖️';
        if (up.startsWith('BAJ')) return '🩺';
        if (up.startsWith('PER')) return '🗓️';
        if (up.startsWith('FOR')) return '🎓';
        if (up === 'N' || up === 'NOCHE') return '🌙';
        if (flags.intercambio) return '🔄';
        return '';
    };

    window.renderTurnoContent = (turno, flags = {}) => {
        const label = window.cleanTurnoLabel(turno);
        const icons = [];
        const tIcon = window.getTurnoIcon(turno, {});
        if (tIcon) icons.push(tIcon);
        if (flags.intercambio) icons.push('\uD83D\uDD03');
        let html = `<span class="turno-label">${label}</span>`;
        [...new Set(icons)].forEach(icon => { html += ` <span class="turno-icon" aria-hidden="true">${icon}</span>`; });
        return html;
    };

    window.ShiftResolver = {
        resolveEmployeeDay: window.resolveEmployeeDay,
        buildIndices: window.buildIndices,
        clearCache: () => _cache.clear(),
        getCanonicalEmployeeId: window.ShiftResolver.getCanonicalEmployeeId,
        createIdentityContext: window.ShiftResolver.createIdentityContext,
        isTitularOfAbsence: window.ShiftResolver.isTitularOfAbsence,
        eventoPerteneceAEmpleado: window.ShiftResolver.eventoPerteneceAEmpleado
    };
    window.resolverTurnoFinal = window.resolveEmployeeDay;

    console.log("[ShiftResolver] Carga finalizada v5.0.");
})();

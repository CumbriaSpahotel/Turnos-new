(function () {
    const normalizeText = (value) => String(value || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();

    const normalizeHorarioText = (value) => normalizeText(value)
        .replace(/\b(turno partido|horario|turno|t\/p)\b/g, '')
        .replace(/[^0-9:/-]+/g, '')
        .trim();

    const titleIncludesHorario = (title, horario) => {
        const normTitle = normalizeText(title);
        if (/\b(turno partido|t\/p|horario)\s*:/.test(normTitle)) return true;
        const normHorario = normalizeHorarioText(horario);
        return !!normHorario && normalizeHorarioText(title).includes(normHorario);
    };

    const cleanDuplicateHorarioTitle = (title) => {
        const raw = String(title || '').trim();
        if (!raw) return '';
        const normTitle = normalizeText(raw);
        if (!/\b(turno partido|t\/p)\s*:/.test(normTitle)) return raw;
        return raw.replace(/\s*\|\s*Horario:\s*.*$/i, '').trim();
    };

    const isCtType = (type) => String(type || '').toUpperCase().includes('CT');
    const isAbsenceType = (type) => {
        const t = String(type || '').toUpperCase();
        return t.startsWith('VAC') || t.startsWith('BAJA') || t.startsWith('PERM') || t === 'OTRO';
    };

    const isEmptyShift = (cell) => {
        if (cell === null || cell === undefined) return true;
        const val = typeof cell === 'object' ? (cell.code || cell.turno || cell.turnoFinal || cell.label || '') : cell;
        const norm = String(val).trim().toUpperCase();
        return !norm || norm === '-' || norm === '—' || norm === 'SIN_TURNO' || norm === 'NO_TURNO';
    };

    const getEmployeeDisplayName = (rawId, context = {}) => {
        if (!rawId) return '';
        const norm = window.normalizeId ? window.normalizeId(rawId) : String(rawId).toLowerCase().trim();
        if (!norm) return String(rawId);

        const employees = context.employees || window.empleadosGlobales || (window.TurnosDB?.getEmpleados ? window.TurnosDB.getEmpleados() : []);
        if (Array.isArray(employees) && employees.length > 0) {
            const found = employees.find(e => {
                const eId = window.normalizeId ? window.normalizeId(e.id) : String(e.id || '').toLowerCase();
                const eInt = window.normalizeId ? window.normalizeId(e.id_interno) : String(e.id_interno || '').toLowerCase();
                const eNom = window.normalizeId ? window.normalizeId(e.nombre) : String(e.nombre || '').toLowerCase();
                return eId === norm || eInt === norm || eNom === norm;
            });
            if (found && found.nombre) return found.nombre;
        }

        const baseIndex = context.baseIndex || (context.aliasesEmpleado ? context : null);
        if (baseIndex && baseIndex.aliasesEmpleado) {
            for (const [nombre, id] of baseIndex.aliasesEmpleado.entries()) {
                const idNorm = window.normalizeId ? window.normalizeId(id) : String(id).toLowerCase();
                const nomNorm = window.normalizeId ? window.normalizeId(nombre) : String(nombre).toLowerCase();
                if (idNorm === norm || nomNorm === norm) {
                    return nombre;
                }
            }
        }

        return String(rawId);
    };

    window.getEmployeeDisplayName = getEmployeeDisplayName;

    const shiftKey = (turno, type = 'NORMAL') => {
        const upperType = String(type || 'NORMAL').toUpperCase();
        const text = normalizeText(turno);

        // 1. Ausencias explícitas (prioridad absoluta)
        if (upperType === 'BAJA_EMPRESA' || upperType === 'CESE') return '';
        if (upperType.startsWith('VAC')) return 'v';
        if (upperType.startsWith('BAJA') || upperType.startsWith('IT') || upperType === 'BM') return 'b';
        if (upperType.startsWith('PERM')) return 'perm';
        if (upperType === 'OTRO') return 'otro';

        if (text.startsWith('vac') || text.includes('vacaciones')) return 'v';
        if (text.startsWith('baja') || text.includes('baja')) return 'b';
        if (text.startsWith('perm') || text.includes('permiso')) return 'perm';
        if (text === 'otro' || text === 'otra ausencia') return 'otro';

        // 1.5 Turnos dobles / compuestos (ej. M/N, Mañana + Noche)
        if (
            text === 'mn' ||
            text === 'm/n' ||
            text === 'm+n' ||
            text === 'm-n' ||
            text === 'm y n' ||
            (text.includes('m') && text.includes('n') && (text.includes('/') || text.includes('+') || text.includes(' y '))) ||
            (text.includes('manana') && text.includes('noche'))
        ) return 'mn';

        // 2. Turno Partido (Coincidencia exacta e inequívoca, antes de otros turnos para no chocar con "tp" o "t/p")
        if (
            text === 'p' ||
            text === 'tp' ||
            text === 't/p' ||
            text.includes('t/p') ||
            text.includes('turno partido') ||
            text.includes('partido')
        ) return 'p';

        // 3. Otros turnos de trabajo (M, T, N)
        if (text.startsWith('m') || text.includes('manana')) return 'm';
        if (text.startsWith('t') || text.includes('tarde')) return 't';
        if (text.startsWith('n') || text.includes('noche')) return 'n';

        // 4. Descanso (D)
        if (text.startsWith('d') || text.includes('descanso')) return 'd';

        // 5. Otros estados y fallbacks
        if (isCtType(upperType)) return 'ct';
        return '';
    };

    const definitions = {
        mn: {
            label: 'Mañana + Noche',
            icon: '☀️🌙',
            publicClass: 'v-doble',
            mobileClass: 'mn',
            adminStyle: 'background:#fef3c7; color:#92400e; border:1px solid #fcd34d;'
        },
        m: {
            label: 'Mañana',
            icon: '\u{2600}\u{FE0F}',
            publicClass: 'v-mañana',
            mobileClass: 'm',
            adminStyle: 'background:#ebfbee; color:#2f9e44; border:1px solid #d3f9d8;'
        },
        t: {
            label: 'Tarde',
            icon: '\u{1F305}',
            publicClass: 'v-tarde',
            mobileClass: 't',
            adminStyle: 'background:#fff9db; color:#f08c00; border:1px solid #ffec99;'
        },
        p: { label: 'T/P',
            icon: '⇅',
            publicClass: 'v-partido',
            mobileClass: 'p',
            adminStyle: 'background:#ede9fe; color:#5b21b6; border:1px solid #c4b5fd;',
            horario: '10:00 - 14:00 / 18:00 - 22:00'
        },
        n: {
            label: 'Noche',
            icon: '\u{1F319}',
            publicClass: 'v-noche',
            mobileClass: 'n',
            adminStyle: 'background:#edf2ff; color:#364fc7; border:1px solid #dbe4ff;'
        },
        d: {
            label: 'Descanso',
            icon: '',
            publicClass: 'v-descanso',
            mobileClass: 'd',
            adminStyle: 'background:#fee2e2; color:#991b1b; border:1px solid #fecaca;'
        },
        v: {
            label: 'Vacaciones',
            icon: '\u{1F3D6}\u{FE0F}',
            publicClass: 'v-vac',
            mobileClass: 'v',
            adminStyle: 'background:#e3f2fd; color:#0277bd; border:1px solid #b3e5fc;'
        },
        b: {
            label: 'Baja 🩺',
            icon: '',
            publicClass: 'v-baja',
            mobileClass: 'b',
            adminStyle: 'background:#f3e8ff; color:#581c87; border:1px solid #d8b4fe;'
        },
        perm: {
            label: 'Permiso 🗓️',
            icon: '',
            publicClass: 'v-permiso',
            mobileClass: 'perm',
            adminStyle: 'background:#fdf4ff; color:#701a75; border:1px solid #f5d0fe;'
        },
        otro: { label: 'Otra ausencia', icon: '', publicClass: 'v-permiso', mobileClass: 'perm', adminStyle: 'background:#f1f5f9; color:#475569; border:1px solid #cbd5e1;' },
        ct: {
            label: 'Cambio',
            icon: '\u{1F504}',
            publicClass: 'v-cambio',
            mobileClass: 'ct',
            adminStyle: 'background:#fff9db; color:#f08c00; border:1px solid #ffec99;'
        },
        empty: {
            label: '',
            icon: '',
            publicClass: 'v-empty',
            mobileClass: 'empty',
            adminStyle: ''
        }
    };

    const loadSavedHorarios = () => {
        try {
            const saved = JSON.parse(localStorage.getItem('turnos_horarios_config') || '{}');
            if (saved.p) definitions.p.horario = saved.p;
            if (saved.m) definitions.m.horario = saved.m;
            if (saved.t) definitions.t.horario = saved.t;
            if (saved.n) definitions.n.horario = saved.n;
        } catch (e) {}
    };
    loadSavedHorarios();

    const describeCell = (cell = {}, context = {}) => {
        const fs = cell._finalState;
        
        // Determinar clave de definición
        let key = 'empty';
        if (fs) {
            key = shiftKey(fs.turnoFinal, fs.isAbsence ? fs.estadoFinal : 'NORMAL');
        } else {
            key = shiftKey(cell.turno, cell.tipo || 'NORMAL');
        }

        // Regla estricta: si es vacío y no hay ausencia aplicable
        const isVac = isAbsenceType(fs ? fs.estadoFinal : cell.tipo) || (fs && fs.isAbsence) || cell.incidencia;
        if (isEmptyShift(cell) && !isVac) {
            return {
                key: 'empty',
                label: '—',
                icon: '',
                icons: [],
                publicClass: 'v-empty',
                mobileClass: 'empty',
                adminStyle: '',
                title: '',
                isAbsence: false,
                cls: 'empty',
                _finalState: fs
            };
        }

        const def = definitions[key] || definitions.empty;
        
        // Estado base
        let label       = def.label || (fs ? fs.turnoFinal : cell.turno) || '';
        let publicClass = def.publicClass;
        let mobileClass = def.mobileClass;
        let adminStyle  = def.adminStyle;
        let icon        = def.icon;
        let title       = '';

        // Prioridad de Lógica Visual si hay FinalState
        if (fs) {
            // 1. Label: si está trabajando, mostramos el turno. Si es ausencia, el estado.
            if (fs.isAbsence) {
                label = def.label; // "Vacaciones", "Baja", etc.
            } else {
                // Mantenemos el label de la definición (Mañana, Tarde, etc.) si es un turno estándar
                label = def.label || fs.turnoFinal || label;
            }

            const showPin = shouldShowPinSustitucion(fs);

            if (showPin) {
                icon = '\u{1F4CC}';
            } else if (fs.isModified || fs.icon === '\u{1F504}' || (fs.icons && fs.icons.includes('\u{1F504}'))) {
                icon = '\u{1F504}';
            } else if (fs.icon && fs.icon !== '\u{1F4CC}') {
                icon = fs.icon;
            } else {
                icon = def.icon; // fallback a icono de definición (ej: 🌙 para Noche)
            }

            const coveredByName = getEmployeeDisplayName(fs.coveredByEmployeeId, context) || fs.coveredByEmployeeId;
            const coversByName = getEmployeeDisplayName(fs.coversEmployeeId, context) || fs.coversEmployeeId;

            // 3. Tooltip (Title) enriquecido
            switch (fs.sourceReason) {
                case 'EVENTO_VAC':
                case 'EVENTO_BAJA':
                case 'EVENTO_PERM':
                    title = fs.coveredByEmployeeId ? `Ausente. Cubierto por: ${coveredByName}` : `Ausencia: ${fs.estadoFinal}`;
                    break;
                case 'EVENTO_SUSTITUCION':
                    title = `Sustituyendo a: ${coversByName}`;
                    break;
                case 'EVENTO_INTERCAMBIO':
                    title = `Intercambio de turno con: ${coveredByName || coversByName}`;
                    break;
                case 'EVENTO_CAMBIO_HOTEL':
                    title = `Cambio de hotel (Destino: ${fs.hotelFinal})`;
                    break;
                case 'EVENTO_REFUERZO':
                    title = `Refuerzo: ${fs.turnoFinal}`;
                    break;
                case 'EVENTO_ANULACION':
                    title = `Evento anulado. Se aplica base.`;
                    break;
                case 'OVERRIDE_MANUAL':
                case 'INTERCAMBIO_MANUAL':
                    title = `Cambio manual en cuadrante`;
                    break;
                case 'BASE_PLANNING':
                    title = `Planificación base Excel`;
                    break;
                default:
                    title = fs.sourceReason || '';
            }
        } else {
            // Lógica fallback legacy (sin motor)
            const type = String(cell.tipo || 'NORMAL').toUpperCase();
            const isCt = key === 'ct' || isCtType(type);
            const isAbsence = isAbsenceType(type);
            
            if (isCt) {
                icon = '🔄';
                title = cell.sustituto ? `Cambio con: ${cell.sustituto}` : 'Cambio de turno';
            } else if (isAbsence && cell.sustituto) {
                title = `Sustituido por: ${cell.sustituto}`;
            } else if (cell.coveringFor) {
                title = `Cubriendo a: ${cell.coveringFor}`;
            }
        }

        // Aplicar horario personalizado si está presente en la celda/evento
        const customHorario = fs?.horario || cell.horario || cell.payload?.horario;
        title = cleanDuplicateHorarioTitle(title);
        if (customHorario) {
            const shiftName = label || fs?.turnoFinal || cell.turno || 'Turno';
            if (!title || title === 'Planificación base Excel') {
                title = `${shiftName}: ${customHorario}`;
            } else if (!titleIncludesHorario(title, customHorario)) {
                title += ` | Horario: ${customHorario}`;
            }
        } else if (key === 'p') {
            const tpHorario = def.horario || '10:00 - 14:00 / 18:00 - 22:00';
            if (!title || title === 'Planificación base Excel') {
                title = `Turno Partido: ${tpHorario}`;
            } else if (!titleIncludesHorario(title, tpHorario) && !title.includes('Horario')) {
                title += ` | Horario: ${tpHorario}`;
            }
        }

        // Regla Definitiva V12.5.32: Sincronizar icons array con el icon calculado
        let finalIcons = (fs?.icons && fs.icons.includes('\u{1F504}')) ? ['\u{1F504}'] : [];
        if (icon) finalIcons.push(icon);
        finalIcons = [...new Set(finalIcons)];

        return {
            key,
            label,
            icon,
            icons: finalIcons,
            publicClass,
            mobileClass,
            adminStyle,
            title,
            horario: customHorario || null,
            isAbsence: fs ? fs.isAbsence : isAbsenceType(cell.tipo),
            cls: key === 'empty' ? 'normal' : key,
            _finalState: fs 
        };
    };

    const shouldShowPinSustitucion = (cell, employee, context) => {
        if (!cell) return false;
        
        // 1. Determinar el tipo de ausencia que se está cubriendo
        const rawAbs = (
            cell.incidencia || cell.incidenciaTitular || cell.tipoAusenciaTitular ||
            cell.ausenciaCubierta || cell.coberturaTipo || cell.sustituyeTipo ||
            cell.absenceType || cell.tipoAbsence || cell.tipoAusencia ||
            (cell.origen && cell.origen.startsWith('SUSTITUCION_') ? cell.origen.replace('SUSTITUCION_', '') : null) ||
            cell.sourceType || cell.reason || cell.source || cell.sourceReason || ''
        );
        const upAbs = String(rawAbs).toUpperCase();
        
        // Regla estricta: solo BAJA, PERMISO, IT (evitando falsos positivos con la palabra 'SUSTITUCION')
        const isMedPerm = (
            upAbs.includes('BAJA') || upAbs.includes('IT') || upAbs.includes('BM') || 
            upAbs.includes('PERMISO') || upAbs.includes('PERM') || upAbs.includes('REPOSO')
        );

        // Exclusiones explícitas (prioridad absoluta)
        if (upAbs.includes('VAC') || upAbs.includes('FORMACION') || upAbs.includes('BAJA_EMPRESA') || upAbs.includes('EMPRESA') || upAbs.includes('CESE')) return false;


        // 2. Determinar si el turno es válido para llevar pin (M, T, N, D)
        const rawShift = cell.code || cell.turno || cell.turnoFinal || cell.label || '';
        const sKey = shiftKey(rawShift, cell.type || cell.estadoFinal || 'NORMAL');
        // El pin 📌 se muestra en Mañana, Tarde, Noche y Descanso si es cobertura de Baja/Permiso
        const isValidPinShift = ['m', 't', 'n', 'd'].includes(sKey);

        // 3. Confirmar que es una cobertura
        const isCoverage = !!(
            cell.sustituto || 
            cell.sustituidoPor || 
            cell.sustitucion ||
            cell.esSustituto ||
            cell.titular_cubierto ||
            cell.sustituyeA ||
            cell.icon === '\u{1F4CC}' || 
            (Array.isArray(cell.icons) && (cell.icons.includes('\u{1F4CC}') || cell.icons.includes('📌'))) ||
            (cell.origen && cell.origen.includes('SUSTITUCION'))
        );

        const result = isMedPerm && isValidPinShift && isCoverage;

        if (window.DEBUG_MODE && context?.view === 'index' && (employee?.nombre || '').includes('Esther')) {
            console.log('[INDEX_PIN_SUSTITUCION_CHECK]', {
                hotel: context.hotel,
                weekStart: context.weekStart,
                fecha: cell.fecha,
                empleado: employee?.nombre,
                turno: rawShift,
                sustituyeA: cell.titular_cubierto || cell.sustituyeA || '?',
                tipoAusenciaTitular: upAbs,
                shouldShowPin: result
            });
        }

        return result;
    };

    const getPublicCellDisplay = (cell, options = {}, employee = null, context = null) => {
        if (cell?.publicHidden === true) return { label: 'No publicado', title: 'Turno oculto', icons: [], code: '—' };
        const compact = !!options.compact;
        const code = String(cell?.code || '').trim().toUpperCase();
        const type = String(cell?.type || '').trim().toUpperCase();
        const rawLabel = String(cell?.label || '').trim();

        // PRIORIDAD DE VALOR: code > type (si no es normal) > label
        let label = '';
        if (code && code !== '—') {
            label = code;
        } else if (type && type !== 'NORMAL') {
            label = type;
        } else {
            label = rawLabel || '—';
        }

        // Normalización a nombres completos para visualización (si no es compacto)
        if (!compact && label !== '—') {
            // Usa el clasificador canónico para evitar variantes de formato
            // como "MAÑANA", "Manana", etc.
            const normKey = shiftKey(label, type || 'NORMAL');
            if (definitions[normKey]?.label) {
                label = definitions[normKey].label;
            } else {
                const fullMap = {
                    'M': 'Mañana', 'MANANA': 'Mañana', 'MAÑANA': 'Mañana',
                    'T': 'Tarde', 'TARDE': 'Tarde',
                    'P': 'T/P', 'TP': 'T/P', 'TURNOPARTIDO': 'T/P',
                    'N': 'Noche', 'NOCHE': 'Noche',
                    'D': 'Descanso', 'DESCANSO': 'Descanso',
                    'VAC': 'Vacaciones', 'VACACIONES': 'Vacaciones',
                    'BAJA': 'Baja', 'IT': 'Baja', 'BM': 'Baja',
                    'PERM': 'Permiso', 'PERMISO': 'Permiso',
                    'FORM': 'Formación', 'FORMACION': 'Formación'
                };
                const up = label.toUpperCase();
                if (fullMap[up]) label = fullMap[up];
            }
        }

        const icons = new Set();
        const explicitIcons = Array.isArray(cell?.icons) ? cell.icons : [];
        explicitIcons.forEach(i => {
            if (['🌙','🏖️','🗓️','🤒','🎓','🔄','📌'].includes(i)) icons.add(i);
        });

        // Iconos por regla estructural (Snapshot V12)
        const isNoche = /noche/i.test(label) || code === 'N' || type === 'NOCHE';
        const isVac   = /vacaciones/i.test(label) || code === 'VAC' || type === 'VAC';
        const isBaja  = /baja|it|bm/i.test(label) || code === 'BAJA' || type === 'BAJA' || type === 'IT';
        const isPerm  = /permiso/i.test(label) || code === 'PERM' || type === 'PERM' || type === 'PERMISO';
        const isForm  = /formaci/i.test(label) || code === 'FORM' || type === 'FORM' || type === 'FORMACION';
        const isPartido = /t\/p|partido/i.test(label) || code === 'TP' || code === 'P' || type === 'PARTIDO' || type === 'TP' || type === 'P';
        const isChanged = !!cell?.changed || !!cell?.intercambio || (cell?.origen && (cell.origen.includes('CAMBIO') || cell.origen.includes('INTERCAMBIO')));

        if (isNoche) icons.add('\u{1F319}');
        if (isVac)   icons.add('\u{1F3D6}\u{FE0F}');
        if (isPartido) icons.add('⇅');
        // Baja y Permiso ya llevan el emoji en el label (Baja 🩺, Permiso 🗓️), no añadir más aquí
        if (isForm)  icons.add('\u{1F313}');
        if (isChanged && !isVac && !isBaja && !isPerm && !isForm) icons.add('\u{1F504}');
        
                // REGLA MAESTRA 📌: Solo si shouldShowPinSustitucion es true 
        // O si ya venía en los iconos explícitos del snapshot (confianza en la persistencia)
        const hasPinInSnapshot = (Array.isArray(cell?.icons) && (cell.icons.includes('\u{1F4CC}') || cell.icons.includes('📌')));
        if (shouldShowPinSustitucion(cell, employee, context) || hasPinInSnapshot) {
            icons.add('\u{1F4CC}');
        } else {
            // Saneamiento de seguridad: si se coló un 📌 por error y NO estaba en el snapshot, lo quitamos
            icons.delete('\u{1F4CC}');
            icons.delete('📌');
        }

        // Compactación para móvil
        if (compact) {
            const compactMap = {
                'Mañana': 'M', 'Tarde': 'T', 'Noche': 'N', 'Descanso': 'D',
                'Vacaciones': 'VAC', 'Baja': 'BAJA', 'Permiso': 'PERM', 'Formación': 'FORM'
            };
            label = compactMap[label] || label;
        }

        // Generar tooltip enriquecido con horario para Turno Partido u horario personalizado
        let title = cleanDuplicateHorarioTitle(cell?.title || '');

        if (title && (title.includes('Cubierto por:') || title.includes('Sustituyendo a:') || title.includes('Intercambio'))) {
            title = title.replace(/\b(EMP-\d+|emp-\d+|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\b/gi, (match) => {
                const resolvedName = getEmployeeDisplayName(match, context);
                return resolvedName && resolvedName !== match ? resolvedName : match;
            });
        }
        const customHorario = cell?.horario || cell?.payload?.horario;
        if (customHorario) {
            const shiftName = label !== '—' ? label : 'Turno';
            if (!title) {
                title = `${shiftName}: ${customHorario}`;
            } else if (!titleIncludesHorario(title, customHorario)) {
                title += ` | Horario: ${customHorario}`;
            }
        } else if (isPartido) {
            const tpHorario = definitions.p?.horario || '10:00 - 14:00 / 18:00 - 22:00';
            if (!title) {
                title = `Turno Partido: ${tpHorario}`;
            } else if (!titleIncludesHorario(title, tpHorario) && !title.includes('Horario')) {
                title += ` | Horario: ${tpHorario}`;
            }
        }

        return {
            label,
            icons: Array.from(icons),
            text: label === '—' ? '—' : `${label}${icons.size ? ' ' + Array.from(icons).join(' ') : ''}`,
            title
        };
    };

    const groupConsecutiveEvents = (events) => {
        if (!events || events.length === 0) return [];
        
        // Tipos que queremos agrupar
        const groupableTypes = ['VAC', 'BAJA', 'PERMISO', 'PERM'];
        
        // Separar los que agrupamos de los que no
        const toGroup = events.filter(e => groupableTypes.some(t => String(e.tipo || '').toUpperCase().startsWith(t)));
        const others = events.filter(e => !groupableTypes.some(t => String(e.tipo || '').toUpperCase().startsWith(t)));
        
        // Agrupar por empleado para procesar por separado
        const byEmp = {};
        toGroup.forEach(e => {
            const rawId = e.empleado_id || e.empleado_uuid || 'unknown';
            const key = window.normalizeId ? window.normalizeId(rawId) : rawId.toLowerCase().trim();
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
                    
                    const sameType = (currentGroup.tipo || '').split(' ')[0] === (e.tipo || '').split(' ')[0];
                    const sameState = (currentGroup.estado || 'activo') === (e.estado || 'activo');
                    const sameMotivo = (currentGroup.observaciones || '').trim().toLowerCase() === (e.observaciones || '').trim().toLowerCase();
                    
                    if (diffDays <= 1 && sameType && sameState && sameMotivo) {
                        const endA = currentGroup.fecha_fin || currentGroup.fecha_inicio;
                        const endB = e.fecha_fin || e.fecha_inicio;
                        currentGroup.fecha_fin = endA > endB ? endA : endB;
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

    const sortEmployees = (employees) => {
        const withIndex = employees.map((e, idx) => ({ ...e, _originalIndex: e._originalIndex !== undefined ? e._originalIndex : idx }));
        return withIndex.sort((a, b) => {
            const isAbsA = a.rowType === 'ausencia_informativa' || a.isAbsence;
            const isAbsB = b.rowType === 'ausencia_informativa' || b.isAbsence;
            if (isAbsA !== isAbsB) return isAbsA ? 1 : -1;

            const orderA = a.orden !== undefined && a.orden !== null ? Number(a.orden) : (a.puestoOrden !== undefined && a.puestoOrden !== null ? Number(a.puestoOrden) : 9999);
            const orderB = b.orden !== undefined && b.orden !== null ? Number(b.orden) : (b.puestoOrden !== undefined && b.puestoOrden !== null ? Number(b.puestoOrden) : 9999);

            if (orderA !== orderB) return orderA - orderB;

            // Tiebreaker 1: fijo > ocasional/apoyo (structural employees first)
            const tipoRank = (e) => {
                const t = String(e.tipoPersonal || e.tipo_personal || e.tipo || 'fijo').toLowerCase();
                if (t === 'fijo') return 0;
                if (t === 'apoyo') return 1;
                return 2; // ocasional, placeholder, etc.
            };
            const rankDiff = tipoRank(a) - tipoRank(b);
            if (rankDiff !== 0) return rankDiff;

            // Tiebreaker 2: stable _originalIndex
            return a._originalIndex - b._originalIndex;
        });
    };

    const normalizeHotelName = (name) => {
        const raw = String(name || '').trim().toLowerCase();
        if (raw === 'cumbria' || raw === 'cumbria spahotel' || raw === 'cumbria spa&hotel') return 'Cumbria Spa&Hotel';
        if (raw === 'guadiana' || raw === 'sercotel' || raw === 'sercotel guadiana') return 'Sercotel Guadiana';
        return name; // fallback
    };

    const getCanonicalHotels = () => {
        return [
            { value: "ALL", label: "Todos los hoteles" },
            { value: "Cumbria Spa&Hotel", label: "Cumbria Spa&Hotel" },
            { value: "Sercotel Guadiana", label: "Sercotel Guadiana" }
        ];
    };

    const buildHotelOptions = (rawHotels) => {
        const canonicals = new Set();
        (rawHotels || []).forEach(h => {
            const norm = normalizeHotelName(h);
            if (norm === 'Cumbria Spa&Hotel' || norm === 'Sercotel Guadiana') {
                canonicals.add(norm);
            }
        });
        
        const options = [{ value: "ALL", label: "Todos los hoteles" }];
        if (canonicals.has('Cumbria Spa&Hotel')) options.push({ value: "Cumbria Spa&Hotel", label: "Cumbria Spa&Hotel" });
        if (canonicals.has('Sercotel Guadiana')) options.push({ value: "Sercotel Guadiana", label: "Sercotel Guadiana" });
        
        return options;
    };

        const isPublicEmployeeVisible = (employee) => {
        if (!employee) return false;
        
        const name = String(employee.nombre || employee.nombreVisible || employee.name || employee.empleado || '').trim().toLowerCase();
        const id = String(employee.empleado_id || employee.id || '').trim().toLowerCase();
        
        if (id.includes('_dup') || name.includes('_dup')) return false;

        const type = String(employee.tipo || employee.tipo_personal || employee.tipoPersonal || '').trim().toLowerCase();

        // 1. REGLA MAESTRA: Determinar si tiene turnos operativos reales
        const daysMap = employee.turnosOperativos || employee.cells || employee.dias || {};
        const turns = Object.values(daysMap);
        const hasOperationalTurns = turns.some(t => {
            // V12.6 FIX: incluir t.label como fallback por si code quedó vacío en el snapshot
            const code = String(t.code || t.turno || t.turnoFinal || t.label || '').toUpperCase();
            return code && code !== '—' && code !== '' && code !== 'SIN_TURNO';
        });

        // 2. REGLA OBLIGATORIA: Próximamente y Vacante son visibles si son operativos (con turnos reales)
        const isProximamente = name.includes('proximamente') || name.includes('próximamente');
        const isVacante = name.includes('vacante') || id.includes('vacante');
        if ((isProximamente || isVacante) && hasOperationalTurns) {
            if (window.DEBUG_MODE) console.log('[PUBLIC_ROW_FILTER] Permitiendo Próximamente/Vacante operativo', { name, id });
            return true;
        }

        // 3. Bloqueos de placeholders técnicos puros (sin turnos operativos)
        if (isVacante && !hasOperationalTurns) return false;
        if ((name === '¿?' || id === '¿?') && !isProximamente) return false;

        // 4. Si es un sustituto operativo con turnos reales, es visible
        const isOperationalSub = !!(
            employee.esSustituto || 
            employee.sustitucion || 
            employee.sustituyeA || 
            employee.titular_cubierto ||
            employee.operativo === true ||
            (employee.rowType && (employee.rowType.includes('operativo') || employee.rowType.includes('sustitucion')))
        );
        if (isOperationalSub && hasOperationalTurns) {
            if (window.DEBUG_MODE) console.log('[PUBLIC_ROW_FILTER] Permitiendo sustituto operativo', { name, id });
            return true;
        }

        // 5. Filtros restrictivos para otros placeholders
        const blockedPatterns = ['sin asignar', 'sinasignar', 'placeholder', 'técnica', 'tecnica', 'control'];
        const matchesBlocked = blockedPatterns.some(p => name.includes(p) || id.includes(p));
        if (matchesBlocked && !hasOperationalTurns) return false;

        // 6. Respetar flags explícitos
        if (employee.internalOnly === true && !hasOperationalTurns) return false;
        if (employee.publicVisible === false && !hasOperationalTurns) return false;

        // 7. Ocultar bajas definitivas (No pertenecen a la empresa)
        if (String(employee.estado || '').includes('Baja Empresa')) return false;

        // 8. Ocultar empleados sin ningún turno operativo ni ausencia en la semana
        const hasAbsenceTurns = employee.isAbsentInformative || employee.rowType === 'ausencia_informativa' || turns.some(t => {
            if (t.isAbsence) return true;
            const code = String(t.code || t.turno || t.turnoFinal || t.label || '').toUpperCase();
            return ['VAC', 'BAJA', 'PERM', 'FORM', 'IT'].some(a => code.includes(a));
        });

        if (!hasOperationalTurns && !hasAbsenceTurns) {
            return false;
        }

        // Caso por defecto: se muestra
        return true;
    };
    const shouldShowNightRestControls = (employee, context) => {
        if (!employee) return false;
        
        // REGLA MAESTRA: Admin Preview NUNCA muestra controles
        if (context?.view === 'admin-preview' || context?.view === 'admin') return false;

        const employeeId = String(employee.empleado_id || employee.id || employee.employeeId || '').trim().toLowerCase();
        const name = String(employee.nombre || employee.nombreVisible || employee.name || employee.empleado || '').trim().toLowerCase();
        const type = String(employee.tipo || employee.tipo_personal || employee.tipoPersonal || '').trim().toLowerCase();
        const role = String(employee.rol || employee.rol_operativo || '').trim().toLowerCase();
        const puesto = String(employee.puesto || employee.categoria || '').trim().toLowerCase();

        const logVisibility = (show, reason) => {
            if (window.DEBUG_MODE || context?.view === 'index') {
                console.log('[NIGHT_REST_CONTROL_VISIBILITY]', {
                    view: context?.view || 'unknown',
                    hotel: context?.hotel || 'unknown',
                    weekStart: context?.weekStart || 'unknown',
                    empleado: name,
                    tipo: type,
                    rol: role,
                    puesto: puesto,
                    showControls: show,
                    reason: reason
                });
            }
        };

        // 1. Exclusiones permanentes (Apoyo, Ocasional, Dirección y VACANTE).
        // EMP-0010 (Sergio) es fijo titular y debe computar; no excluir por nombre de pila.
        const normName = normalizeText(name);
        const normId = normalizeText(employeeId);
        const normInternalId = normalizeText(employee.id_interno || '');
        const isSergioDireccion = normId === 'emp-0004' ||
            normInternalId === 'emp-0004' ||
            normName === 'sergio sanchez' ||
            normName === 's. sanchez' ||
            normName === 's sanchez' ||
            normName === 's. sancchez' ||
            normName === 's sancchez' ||
            (normName.startsWith('s') && (normName.includes('sanchez') || normName.includes('sancchez')));
        if (name.includes('vacante') || name === '¿?' || name.includes('sin asignar') || isSergioDireccion) {
            logVisibility(false, 'excluded_placeholder_or_direction_by_name');
            return false;
        }
        const isNatalio = employeeId === 'natalio' || normalizeText(name) === 'natalio' || normalizeText(employee.id_interno || '') === 'emp-0006';
        const isDiana = employeeId === 'diana' ||
            normId === 'diana' ||
            normId === 'emp-0009' ||
            normInternalId === 'emp-0009' ||
            normName === 'diana' ||
            normalizeText(employee.id_interno || '') === 'emp-0009';
        const isSupport = type.includes('apoyo') || type.includes('ocasional') || role.includes('apoyo') || role.includes('ocasional') || puesto.includes('apoyo') || puesto.includes('ocasional');
        if (isSupport && !isNatalio && !isDiana) {
            logVisibility(false, 'excluded_support_staff_robust');
            return false;
        }
        const excludedRoles = ['direccion', 'jefatura', 'jefa', 'gerencia', 'administracion', 'mantenimiento_externo', 'limpieza_externa'];
        if (excludedRoles.some(r => role.includes(r) || puesto.includes(r))) {
            logVisibility(false, 'excluded_rol_puesto_direccion_jefatura');
            return false;
        }

        // 2. DETECCIÓN DINÁMICA DE AUSENCIAS (FULL WEEK RULE)
        const daysMap = employee.turnosOperativos || employee.cells || employee.dias || {};
        const turns = Object.values(daysMap);
        const dayCount = turns.length;
        
        const hasOperationalTurns = turns.some(t => {
            const code = String(t.code || t.turno || t.turnoFinal || '').toUpperCase();
            return code && code !== '—' && code !== '' && code !== 'SIN_TURNO' && code !== 'VAC' && !code.includes('BAJA') && !code.includes('PERM');
        });

        // Vacaciones toda la semana
        const isAllVacation = dayCount >= 7 && turns.every(t => {
            const c = String(t.code || t.turno || t.turnoFinal || t.label || '').toUpperCase();
            return c === 'VAC' || c.includes('VACACIONES');
        });
        if (isAllVacation) {
            logVisibility(false, 'excluded_vacaciones_total_week');
            return false;
        }

        // Baja toda la semana
        const isAllBaja = dayCount >= 7 && turns.every(t => {
            const c = String(t.code || t.turno || t.turnoFinal || t.label || '').toUpperCase();
            return c === 'BAJA' || c.includes('BAJA') || c === 'IT' || c === 'BM';
        });
        if (isAllBaja) {
            logVisibility(false, 'excluded_baja_total_week');
            return false;
        }

        // Permiso toda la semana
        const isAllPermiso = dayCount >= 7 && turns.every(t => {
            const c = String(t.code || t.turno || t.turnoFinal || t.label || '').toUpperCase();
            return c === 'PERM' || c.includes('PERMISO');
        });
        if (isAllPermiso) {
            logVisibility(false, 'excluded_permiso_total_week');
            return false;
        }

        // 3. REGLA DE BAJA PARCIAL: Si tiene turnos operativos y no es ausencia TOTAL, muestra controles
        if (hasOperationalTurns) {
            logVisibility(true, 'ordinary_employee_with_partial_absence');
            return true;
        }
        logVisibility(false, 'no_operational_turns_or_total_absence');
        return false;
    };

    const isEmployeeTerminated = (profile = {}, evalDate = null) => {
        if (!profile) return false;
        const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const isExcedencia = norm(profile.estado_empresa || '').includes('excedencia') || norm(profile.estado || '').includes('excedencia');
        if (isExcedencia) return false;

        const rawFechaBaja = profile.fecha_baja ? String(profile.fecha_baja).trim().slice(0, 10) : null;

        if (rawFechaBaja) {
            const targetDate = evalDate ? String(evalDate).trim().slice(0, 10) : (window.isoDate ? window.isoDate(new Date()) : new Date().toISOString().slice(0, 10));
            return targetDate > rawFechaBaja;
        }

        if (profile.activo === false) return true;
        const estadoEmpresa = norm(profile.estado_empresa || profile.estado || '');
        if (estadoEmpresa.includes('baja') || estadoEmpresa.includes('inactivo')) return true;

        return false;
    };

        const isNightShift = (val) => {
        if (!val) return false;
        if (typeof val === 'object') {
            const code = String(val.code || val.turno || val.turnoFinal || '').trim().toUpperCase();
            const lbl = String(val.label || '').trim().toUpperCase();
            return code.startsWith('N') || code.includes('/N') || code.includes('+N') || code.includes('N/') || code === 'MN' || lbl.includes('NOCHE');
        }
        const s = String(val).trim().toUpperCase();
        return s.startsWith('N') || s.includes('/N') || s.includes('+N') || s.includes('N/') || s === 'MN' || s.includes('NOCHE');
    };

    const SPECIAL_REST_MMDD = new Set(['12-24', '12-25', '12-31', '01-01']);

    /**
     * Devuelve true si la fecha corresponde a 24, 25, 31 de diciembre o 1 de enero (cualquier año).
     */
    const isSpecialRestDate = (fechaStr) => {
        const raw = String(fechaStr || '').trim();
        if (!raw) return false;
        const isoMatch = raw.match(/^\d{4}-(\d{2}-\d{2})/);
        if (isoMatch) return SPECIAL_REST_MMDD.has(isoMatch[1]);
        const dmyMatch = raw.match(/^(\d{2})\/(\d{2})\/\d{2,4}$/);
        if (dmyMatch) return SPECIAL_REST_MMDD.has(`${dmyMatch[2]}-${dmyMatch[1]}`);
        return false;
    };

    window.TurnosRules = {
        isNightShift,
        isSpecialRestDate,
        normalizeText,
        titleIncludesHorario,
        cleanDuplicateHorarioTitle,
        shiftKey,
        isCtType,
        isAbsenceType,
        isEmptyShift,
        describeCell,
        shouldShowPinSustitucion,
        isPublicEmployeeVisible,
        shouldShowNightRestControls,
        shouldShowPin: shouldShowPinSustitucion, // Alias for backward compatibility
        sortEmployees,
        normalizeHotelName,
        getCanonicalHotels,
        buildHotelOptions,
        getPublicCellDisplay,
        groupConsecutiveEvents,
        isEmployeeTerminated,
        definitions
    };
    window.groupConsecutiveEvents = groupConsecutiveEvents; // Alias para compatibilidad modular
    window.isEmployeeTerminated = isEmployeeTerminated; // Alias global centralizado
})();





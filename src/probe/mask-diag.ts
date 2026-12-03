// @ts-nocheck
/**
 * 遮罩（cc.Mask）診斷模組
 *
 * 背景：部分專案在插件面板的 <webview> 中執行時，cc.Mask 遮罩下的子節點會整體消失、
 * 露出底下的白色背景，而在普通瀏覽器預覽中正常。cc.Mask 完全依賴模板緩衝（stencil）：
 *   1. clear 階段：stencilFunc(NEVER) + failOp=ZERO/REPLACE 清位
 *   2. area  階段：stencilFunc(NEVER) + failOp=REPLACE 寫入形狀對應的位
 *   3. 子節點：    stencilFunc(EQUAL, 累計位) 只畫在形狀內
 * 只要「寫入」沒發生或「測試位」與「寫入位」對不上，子節點就會被整體裁掉，露出父級白底。
 *
 * 本模組只做旁路觀測（所有 GL 包裝都是原樣透傳），不會修改任何渲染狀態：
 *   - 記錄 WebGL 上下文真實屬性（stencil / STENCIL_BITS）與上下文的來源，判斷是否有人搶跑
 *     建立了無模板緩衝的上下文；
 *   - 統計每幀 stencil 呼叫，並在「場景裡有 Mask 但一幀內沒有任何 stencil 呼叫」時告警；
 *   - 遍歷場景匯出每個 Mask 的類型 / inverted / alphaThreshold / 材質完整性 / 貼圖符合情況；
 *   - 暴露 window.__mcpMaskDiag() 手動取完整報告（遊戲 DevTools 主控台可直接執行）。
 */

import { getCcEngine } from './engine-helper';
import { Logger } from './logger';

const FRAME_TRACE_LIMIT = 240;

const DS_FUNC_NAMES: any = {
    512: 'NEVER',
    513: 'LESS',
    514: 'EQUAL',
    515: 'LEQUAL',
    516: 'GREATER',
    517: 'NOTEQUAL',
    518: 'GEQUAL',
    519: 'ALWAYS',
};

const STENCIL_OP_NAMES: any = {
    0: 'ZERO',
    7680: 'KEEP',
    7681: 'REPLACE',
    7682: 'INCR',
    7683: 'DECR',
    5386: 'INVERT',
    34055: 'INCR_WRAP',
    34056: 'DECR_WRAP',
};

// gfx 列舉（注意與 GL 常數不同：gfx 裡 DISABLE=0 / ENABLE=1 / INHERIT=2）
const GFX_STENCIL_TEST_NAMES: any = { 0: 'DISABLE', 1: 'ENABLE', 2: 'INHERIT' };

const MASK_TYPE_NAMES: any = { 0: 'RECT', 1: 'ELLIPSE', 2: 'IMAGE_STENCIL' };

const RENDER_COMP_KEYWORDS = [
    'Sprite', 'Label', 'RichText', 'Graphics', 'Skeleton', 'Particle',
    'Mesh', 'MotionStreak', 'DragonBones', 'Tiled', 'VideoPlayer', 'WebView',
];

interface DiagState {
    gl: any;
    glSource: string;
    hooked: boolean;
    backup: any;
    frames: number;
    frameStamp: number;
    opsThisFrame: number;
    opsLastFrame: number;
    opsTotal: number;
    framesWithOps: number;
    traces: any[];
    lastFrameTraces: any[];
    directorBound: boolean;
}

const state: DiagState = {
    gl: null,
    glSource: 'unknown',
    hooked: false,
    backup: null,
    frames: 0,
    frameStamp: 0,
    opsThisFrame: 0,
    opsLastFrame: 0,
    opsTotal: 0,
    framesWithOps: 0,
    traces: [],
    lastFrameTraces: [],
    directorBound: false,
};

function safe(fn: any, fallback: any = null) {
    try { return fn(); } catch (e) { return fallback; }
}

function getEngine() {
    return safe(() => getCcEngine(), null);
}

function fmtFunc(v: any) {
    return DS_FUNC_NAMES[v] !== undefined ? DS_FUNC_NAMES[v] : String(v);
}

function fmtOp(v: any) {
    return STENCIL_OP_NAMES[v] !== undefined ? STENCIL_OP_NAMES[v] : String(v);
}

function getStore(): any {
    return safe(() => (window.__mcpMaskDiagState = state), state);
}

function pushTrace(entry: any) {
    state.traces.push(entry);
    if (state.traces.length > FRAME_TRACE_LIMIT) state.traces.shift();
}

/**
 * 在引擎真實上下文上安裝唯讀的 stencil 旁路記錄器。
 * 所有函式均為原樣透傳，唯一副作用是計數器與環形緩衝。
 */
export function installMaskDiagnostics(gl: any, source?: string) {
    if (!gl || state.hooked || state.gl === gl) return;
    state.gl = gl;
    state.glSource = source || (() => {
        try {
            const ccEng = getEngine();
            if (ccEng && ccEng.game && ccEng.game._renderContext === gl) return 'cc.game._renderContext';
            if (window.__mcpGLContext === gl) return 'getContext-capture';
        } catch (e) { }
        return 'unknown';
    })();
    state.hooked = true;

    const backup: any = {};
    const wrap = (name: string, recorder?: (args: any[]) => any) => {
        const original = gl[name];
        if (typeof original !== 'function') return;
        backup[name] = original;
        gl[name] = function (...args: any[]) {
            if (recorder) {
                try { recorder(args); } catch (e) { }
                state.opsThisFrame++;
                state.opsTotal++;
            }
            return original.apply(this, args);
        };
    };

    const record = (name: string, args: any[], detail: string) => {
        const entry = {
            f: state.frameStamp,
            t: Math.round(performance.now()),
            c: name,
            d: detail,
        };
        pushTrace(entry);
    };

    wrap('stencilFunc', (args) => record('stencilFunc', args, `func=${fmtFunc(args[0])} ref=${args[1]} mask=${args[2]}`));
    wrap('stencilFuncSeparate', (args) => record('stencilFuncSeparate', args, `face=${args[0]} func=${fmtFunc(args[1])} ref=${args[2]} mask=${args[3]}`));
    wrap('stencilOp', (args) => record('stencilOp', args, `fail=${fmtOp(args[0])} zfail=${fmtOp(args[1])} zpass=${fmtOp(args[2])}`));
    wrap('stencilOpSeparate', (args) => record('stencilOpSeparate', args, `face=${args[0]} fail=${fmtOp(args[1])} zfail=${fmtOp(args[2])} zpass=${fmtOp(args[3])}`));
    wrap('stencilMask', (args) => record('stencilMask', args, `mask=${args[0]}`));
    wrap('stencilMaskSeparate', (args) => record('stencilMaskSeparate', args, `face=${args[0]} mask=${args[1]}`));
    wrap('clearStencil', (args) => record('clearStencil', args, `s=${args[0]}`));

    // enable / disable 只在 STENCIL_TEST 上計數，避免污染 trace
    const STENCIL_TEST = gl.STENCIL_TEST;
    const originalEnable = gl.enable;
    if (typeof originalEnable === 'function') {
        backup.enable = originalEnable;
        gl.enable = function (cap: any) {
            if (cap === STENCIL_TEST) {
                state.opsThisFrame++;
                state.opsTotal++;
                pushTrace({ f: state.frameStamp, t: Math.round(performance.now()), c: 'enable', d: 'STENCIL_TEST' });
            }
            return originalEnable.apply(this, arguments);
        };
    }
    const originalDisable = gl.disable;
    if (typeof originalDisable === 'function') {
        backup.disable = originalDisable;
        gl.disable = function (cap: any) {
            if (cap === STENCIL_TEST) {
                state.opsThisFrame++;
                state.opsTotal++;
                pushTrace({ f: state.frameStamp, t: Math.round(performance.now()), c: 'disable', d: 'STENCIL_TEST' });
            }
            return originalDisable.apply(this, arguments);
        };
    }
    const originalClear = gl.clear;
    if (typeof originalClear === 'function') {
        backup.clear = originalClear;
        const STENCIL_BUFFER_BIT = gl.STENCIL_BUFFER_BIT;
        gl.clear = function (bits: any) {
            // 幀首清屏也會帶 STENCIL_BUFFER_BIT，只進 trace 不計數，避免掩蓋「整幀沒有遮罩批次」的告警
            if (bits & STENCIL_BUFFER_BIT) {
                pushTrace({ f: state.frameStamp, t: Math.round(performance.now()), c: 'clear', d: 'STENCIL_BUFFER_BIT' });
            }
            return originalClear.apply(this, arguments);
        };
    }

    state.backup = backup;
    try {
        window.__mcpGLStencilRecorder = { state, backup };
        Logger.log('[McpMaskDiag] stencil 旁路記錄器已掛載（唯讀透傳，不改渲染狀態）');
    } catch (e) { }
}

/** 還原 stencil 記錄器（A/B 排查用，不影響 profiler 的統計 Hook） */
export function restoreMaskDiagnostics() {
    if (!state.hooked || !state.gl || !state.backup) return false;
    const gl = state.gl;
    Object.keys(state.backup).forEach((name) => {
        try { gl[name] = state.backup[name]; } catch (e) { }
    });
    state.backup = null;
    state.hooked = false;
    Logger.log('[McpMaskDiag] stencil 旁路記錄器已還原');
    return true;
}

function bindDirectorFrames() {
    if (state.directorBound) return;
    const eng = getEngine();
    if (!eng || !eng.director || !eng.Director) return;
    state.directorBound = true;
    safe(() => {
        eng.director.on(eng.Director.EVENT_BEFORE_DRAW, () => {
            state.opsLastFrame = state.opsThisFrame;
            if (state.opsLastFrame > 0) {
                state.framesWithOps++;
                state.lastFrameTraces = state.traces.filter((t) => t.f === state.frameStamp);
            }
            state.opsThisFrame = 0;
            state.frameStamp++;
            state.frames++;
            // 只保留最近兩幀的 trace，避免無限增長
            if (state.traces.length > FRAME_TRACE_LIMIT / 2) {
                state.traces = state.traces.slice(-Math.floor(FRAME_TRACE_LIMIT / 2));
            }
        });
    });
}

function componentClassName(comp: any) {
    const eng = getEngine();
    let name = '';
    if (eng && eng.js && typeof eng.js.getClassName === 'function') {
        name = safe(() => eng.js.getClassName(comp), '') || '';
    }
    if (!name) name = comp && (comp.name || (comp.constructor && comp.constructor.name)) || '';
    const m = String(name).match(/<(.+)>/);
    return m ? m[1] : String(name);
}

function isMaskComponent(comp: any) {
    if (!comp) return false;
    const eng = getEngine();
    if (eng && eng.Mask && safe(() => comp instanceof eng.Mask, false)) return true;
    return componentClassName(comp).indexOf('Mask') !== -1;
}

function isRenderComponent(comp: any) {
    const name = componentClassName(comp);
    if (!name) return false;
    for (let i = 0; i < RENDER_COMP_KEYWORDS.length; i++) {
        if (name.indexOf(RENDER_COMP_KEYWORDS[i]) !== -1) return true;
    }
    return false;
}

function getMaskType(mask: any) {
    const eng = getEngine();
    const typeMap = eng && eng.Mask && eng.Mask.Type ? eng.Mask.Type : null;
    const value = safe(() => mask.type, undefined);
    let name = MASK_TYPE_NAMES[value] || String(value);
    if (typeMap) {
        for (const key in typeMap) {
            if (typeMap[key] === value) { name = key; break; }
        }
    }
    return { value, name };
}

function readPassStencil(material: any) {
    return safe(() => {
        if (!material) return null;
        const rendererMat = material.effect || material._effect || material;
        const passes = rendererMat && (rendererMat._passes || rendererMat.passes);
        const pass = passes && passes[0];
        if (!pass) return null;
        return {
            test: GFX_STENCIL_TEST_NAMES[pass._stencilTest] || String(pass._stencilTest),
            func: fmtFunc(pass._stencilFuncFront),
            ref: pass._stencilRefFront,
            readMask: pass._stencilMaskFront,
            writeMask: pass._stencilWriteMaskFront,
            failOp: fmtOp(pass._stencilFailOpFront),
            zFailOp: fmtOp(pass._stencilZFailOpFront),
            zPassOp: fmtOp(pass._stencilZPassOpFront),
        };
    }, null);
}

function getSpriteFrameTextures(spriteFrame: any) {
    const eng = getEngine();
    return safe(() => {
        if (!spriteFrame) return null;
        const tex = spriteFrame.getTexture ? spriteFrame.getTexture() : spriteFrame._texture;
        const info: any = {
            loaded: typeof spriteFrame.textureLoaded === 'function' ? !!spriteFrame.textureLoaded() : null,
            uuid: spriteFrame._uuid || spriteFrame.uuid || '',
            name: spriteFrame.name || spriteFrame._name || '',
            texture: null,
        };
        if (tex) {
            info.texture = {
                uuid: tex._uuid || tex.uuid || '',
                name: tex.name || tex._name || '',
                width: tex.width || 0,
                height: tex.height || 0,
                isDynamicAtlas: !!tex._isDynamicAtlas,
                isRenderTexture: !!(eng && eng.RenderTexture && safe(() => tex instanceof eng.RenderTexture, false)),
            };
        }
        return info;
    }, null);
}

function countDescendantRenderComponents(node: any, limit = 500) {
    let count = 0;
    let visited = 0;
    const walk = (n: any) => {
        if (!n || visited >= limit) return;
        visited++;
        const comps = n._components || [];
        for (let i = 0; i < comps.length; i++) {
            if (isRenderComponent(comps[i])) { count++; break; }
        }
        const children = n.children || [];
        for (let i = 0; i < children.length; i++) walk(children[i]);
    };
    walk(node);
    return count;
}

function buildNodePath(node: any) {
    const names = [];
    let cur = node;
    let guard = 0;
    while (cur && cur.name && guard < 40) {
        names.unshift(cur.name);
        cur = cur.parent;
        guard++;
    }
    return names.join('/');
}

function collectMasks() {
    const eng = getEngine();
    const scene = safe(() => eng.director.getScene(), null);
    if (!scene) return [];
    const result = [];
    const walk = (node: any, parentMaskDepth: number) => {
        if (!node || node.isValid === false) return;
        const comps = node._components || [];
        let maskComp: any = null;
        for (let i = 0; i < comps.length; i++) {
            if (isMaskComponent(comps[i])) { maskComp = comps[i]; break; }
        }
        if (maskComp) {
            const type = getMaskType(maskComp);
            const spriteFrame = safe(() => maskComp.spriteFrame, null);
            const sfTextures = getSpriteFrameTextures(spriteFrame);
            const mainMaterial = safe(() => (maskComp._materials && maskComp._materials[0]) || null, null);
            const enableMaterial = safe(() => maskComp._enableMaterial || null, null);
            const clearMaterial = safe(() => maskComp._clearMaterial || null, null);
            const exitMaterial = safe(() => maskComp._exitMaterial || null, null);

            let textureMatches = null;
            if (type.name === 'IMAGE_STENCIL' && spriteFrame) {
                const expected = safe(() => spriteFrame.getTexture(), null);
                const actual = safe(() => mainMaterial && mainMaterial.getProperty && mainMaterial.getProperty('texture'), null);
                if (expected && actual) {
                    const a = expected._uuid || expected.uuid || expected.id;
                    const b = actual._uuid || actual.uuid || actual.id;
                    textureMatches = !!(a && b && a === b);
                }
            }

            const sameNodeRenderComps = [];
            for (let i = 0; i < comps.length; i++) {
                if (comps[i] !== maskComp && isRenderComponent(comps[i])) sameNodeRenderComps.push(componentClassName(comps[i]));
            }

            const cameras = eng && eng.Camera && eng.Camera.cameras ? eng.Camera.cameras : [];
            let renderedByCamera = null;
            if (cameras && cameras.length) {
                const group = safe(() => node.groupIndex, 0) || 0;
                renderedByCamera = false;
                for (let c = 0; c < cameras.length; c++) {
                    const cam = cameras[c];
                    if (!cam || cam.enabled === false) continue;
                    if (((cam.cullingMask >>> 0) & (1 << group)) !== 0) { renderedByCamera = true; break; }
                }
            }

            result.push({
                path: buildNodePath(node),
                uuid: safe(() => node.uuid, '') || '',
                active: safe(() => node.active !== false, null),
                activeInHierarchy: safe(() => node.activeInHierarchy !== false, null),
                enabled: safe(() => maskComp.enabled !== false, null),
                type: type.name,
                typeValue: type.value,
                inverted: safe(() => !!maskComp.inverted, false),
                alphaThreshold: safe(() => maskComp.alphaThreshold, null),
                nestingDepth: parentMaskDepth + 1,
                groupIndex: safe(() => node.groupIndex, null),
                renderedByCamera,
                spriteFrame: sfTextures,
                maskTextureMatchesSpriteFrame: textureMatches,
                materials: {
                    main: !!mainMaterial,
                    enable: !!enableMaterial,
                    exit: !!exitMaterial,
                    clear: !!clearMaterial,
                },
                stencil: {
                    main: readPassStencil(mainMaterial),
                    enable: readPassStencil(enableMaterial),
                    clear: readPassStencil(clearMaterial),
                },
                sameNodeRenderComponents: sameNodeRenderComps,
                descendantRenderComponents: countDescendantRenderComponents(node),
            });
        }
        const children = node.children || [];
        for (let i = 0; i < children.length; i++) {
            walk(children[i], maskComp ? parentMaskDepth + 1 : parentMaskDepth);
        }
    };
    walk(scene, 0);
    return result;
}

function decodeStencilTrace(traces: any[]) {
    // 把一幀內的呼叫序列壓縮成可讀的「遮罩批次」摘要：
    // write 批次（NEVER + ZERO/REPLACE 的位操作）與最後的測試位（EQUAL）
    const writes = [];
    let lastTest = null;
    let enabled = null;
    for (let i = 0; i < traces.length; i++) {
        const t = traces[i];
        if (t.c === 'enable' || t.c === 'disable') {
            enabled = t.c === 'enable';
            continue;
        }
        if (t.c === 'stencilFunc' || t.c === 'stencilFuncSeparate') {
            const func = t.c === 'stencilFunc' ? t.d.match(/func=(\w+)/) : t.d.match(/func=(\w+)/);
            const ref = t.d.match(/ref=(-?\d+)/);
            const mask = t.d.match(/mask=(-?\d+)/);
            const funcName = func ? func[1] : '';
            if (funcName === 'NEVER' && ref && mask) {
                writes.push({ func: funcName, ref: Number(ref[1]), mask: Number(mask[1]) });
            } else if (funcName === 'EQUAL' && ref && mask) {
                lastTest = { func: funcName, ref: Number(ref[1]), mask: Number(mask[1]) };
            }
            continue;
        }
        if (t.c === 'stencilOp' || t.c === 'stencilOpSeparate') {
            const fail = t.d.match(/fail=(\w+)/);
            if (fail && writes.length) writes[writes.length - 1].failOp = fail[1];
        }
    }
    let refMatch = null;
    if (lastTest && writes.length) {
        let written = 0;
        for (let i = 0; i < writes.length; i++) {
            if (writes[i].failOp === 'REPLACE') written |= (writes[i].ref & writes[i].mask);
            else if (writes[i].failOp === 'ZERO') written &= ~((writes[i].ref & writes[i].mask) >>> 0);
        }
        refMatch = ((lastTest.ref & lastTest.mask) === (written & lastTest.mask));
    }
    return { enabled, writes, lastTest, refMatch };
}

export function collectMaskReport() {
    const eng = getEngine();
    const gl = state.gl || safe(() => eng.game._renderContext, null);
    const masks = collectMasks();
    const attrs = safe(() => (gl && gl.getContextAttributes ? gl.getContextAttributes() : null), null);
    const stencilBits = safe(() => (gl ? gl.getParameter(gl.STENCIL_BITS) : null), null);
    const depthBits = safe(() => (gl ? gl.getParameter(gl.DEPTH_BITS) : null), null);
    const contextLost = safe(() => (gl && gl.isContextLost ? gl.isContextLost() : null), null);
    const renderType = safe(() => eng.game.renderType, null);
    const webglRenderType = safe(() => eng.game.RENDER_TYPE_WEBGL, 1);

    const probeInfo = safe(() => window.__mcpGLContextInfo || null, null);
    const lastFrame = state.lastFrameTraces && state.lastFrameTraces.length ? state.lastFrameTraces : state.traces;
    const lastFrameTrace = lastFrame.slice(-80).map((t: any) => `f${t.f} ${t.c} ${t.d}`);
    const decoded = decodeStencilTrace(lastFrame);
    const warnings: string[] = [];

    if (eng && renderType !== null && webglRenderType !== null && renderType !== webglRenderType) {
        warnings.push(`引擎目前不是 WebGL 渲染模式（renderType=${renderType}），cc.Mask 在 Canvas 模式下不受支援`);
    }
    if (attrs && attrs.stencil === false) {
        warnings.push('WebGL 上下文的 stencil 屬性為 false：模板緩衝缺失，cc.Mask 會失效（注意：無模板緩衝時 clear-stencil 的全螢幕白色矩形會通過模板測試，可能整片刷白）');
    }
    if (stencilBits === 0) {
        warnings.push('gl.getParameter(STENCIL_BITS) = 0：目前幀緩衝沒有模板位，cc.Mask 無法運作');
    }
    if (stencilBits !== null && stencilBits > 0 && stencilBits < 8 && masks.length) {
        warnings.push(`STENCIL_BITS=${stencilBits}（引擎按 8 層遮罩設計），巢狀遮罩超過 ${stencilBits} 層會裁剪異常`);
    }
    if (contextLost) warnings.push('WebGL 上下文已遺失（isContextLost=true），所有遮罩狀態都會失效');
    if (masks.length && state.frames > 30 && state.opsTotal === 0) {
        warnings.push(`場景中存在 ${masks.length} 個 Mask，但從未觀察到任何 stencil 呼叫（遮罩可能沒有走模板路徑）`);
    } else if (masks.length && state.frames > 30 && state.opsLastFrame === 0) {
        warnings.push(`場景中存在 ${masks.length} 個 Mask，但上一幀沒有任何 stencil 呼叫（遮罩可能被跳過/未渲染）`);
    }
    if (decoded.lastTest && decoded.writes.length && decoded.refMatch === false) {
        warnings.push(`疑似遮罩寫入位與測試位不符合：最後測試 ref=${decoded.lastTest.ref}/mask=${decoded.lastTest.mask}，` +
            `寫入批次=${JSON.stringify(decoded.writes)}。這會讓遮罩子節點整體被裁掉，露出父級底色`);
    }
    masks.forEach((m: any) => {
        if (!m.materials.main || !m.materials.enable || !m.materials.clear) {
            warnings.push(`[${m.path}] Mask 材質不完整（main/enable/clear=${m.materials.main}/${m.materials.enable}/${m.materials.clear}），會觸發 Error 9000 類問題`);
        }
        if (m.type === 'IMAGE_STENCIL') {
            if (!m.spriteFrame || !m.spriteFrame.texture) {
                warnings.push(`[${m.path}] IMAGE_STENCIL 遮罩沒有 spriteFrame/貼圖，stencil 形狀不會被寫入`);
            } else if (m.spriteFrame.loaded === false) {
                warnings.push(`[${m.path}] IMAGE_STENCIL 遮罩貼圖尚未載入完成（textureLoaded=false）`);
            }
            if (m.maskTextureMatchesSpriteFrame === false) {
                warnings.push(`[${m.path}] 遮罩材質上的貼圖與 spriteFrame 目前貼圖不一致（動態圖集重打包後材質未重新整理）`);
            }
        }
        if (m.sameNodeRenderComponents.length) {
            warnings.push(`[${m.path}] Mask 與渲染元件掛在同一節點（${m.sameNodeRenderComponents.join(',')}），官方限制會導致遮罩區域顯示為白底`);
        }
        if (m.renderedByCamera === false) {
            warnings.push(`[${m.path}] 沒有任何啟用的相機 cullingMask 包含該節點分組（groupIndex=${m.groupIndex}），其子節點不會被繪製`);
        }
        if (m.activeInHierarchy === false) {
            warnings.push(`[${m.path}] Mask 節點在層級中未啟用（activeInHierarchy=false）`);
        }
    });

    return {
        generatedAt: new Date().toISOString(),
        engine: {
            version: safe(() => eng.ENGINE_VERSION, null),
            renderType,
            webglRenderType,
            isWebGL: renderType !== null && webglRenderType !== null ? renderType === webglRenderType : null,
            maskClassPresent: !!(eng && eng.Mask),
        },
        context: {
            attributes: attrs,
            stencilBits,
            depthBits,
            contextLost,
            versionString: safe(() => (gl ? gl.getParameter(gl.VERSION) : null), null),
            rendererString: safe(() => (gl ? gl.getParameter(gl.RENDERER) : null), null),
            probeSource: state.glSource || safe(() => window.__mcpGLContextSource || (probeInfo && probeInfo.source) || 'unknown', 'unknown'),
            capturedByProbe: probeInfo,
            hookedByProbe: state.hooked,
        },
        stencil: {
            framesObserved: state.frames,
            opsTotal: state.opsTotal,
            opsLastFrame: state.opsLastFrame,
            framesWithOps: state.framesWithOps,
            lastFrameDecoded: decoded,
            lastFrameTrace,
        },
        masks,
        warnings,
    };
}

export function formatMaskReport(report: any) {
    const lines: string[] = [];
    lines.push('==================== 遮罩(Mask)診斷報告 ====================');
    lines.push(`生成時間: ${report.generatedAt}`);
    const e = report.engine || {};
    lines.push(`引擎: ${e.version || '?'} | renderType=${e.renderType} | WebGL模式=${e.isWebGL} | cc.Mask=${e.maskClassPresent}`);
    const c = report.context || {};
    const attrs = c.attributes || {};
    lines.push(`上下文: ${c.probeSource} | stencil屬性=${attrs.stencil} | STENCIL_BITS=${c.stencilBits} | DEPTH_BITS=${c.depthBits} | lost=${c.contextLost}`);
    lines.push(`渲染器: ${c.rendererString} | ${c.versionString}`);
    if (c.capturedByProbe) {
        lines.push(`上下文擷取: type=${c.capturedByProbe.type} canvas=#${c.capturedByProbe.canvasId} size=${c.capturedByProbe.canvasSize} 請求屬性=${JSON.stringify(c.capturedByProbe.attrs)}`);
    }
    const s = report.stencil || {};
    lines.push(`stencil 呼叫: 總計=${s.opsTotal} 上一幀=${s.opsLastFrame} 有呼叫的幀數=${s.framesWithOps}/${s.framesObserved}`);
    const d = s.lastFrameDecoded || {};
    if (d.lastTest) {
        lines.push(`一幀解碼: 測試=${d.lastTest.func}(ref=${d.lastTest.ref},mask=${d.lastTest.mask}) 寫入批次=${JSON.stringify(d.writes)} 位符合=${d.refMatch}`);
    }
    lines.push(`Mask 數量: ${report.masks.length}`);
    report.masks.forEach((m: any, idx: number) => {
        lines.push(`  [${idx}] ${m.path}`);
        lines.push(`      類型=${m.type} inverted=${m.inverted} alphaThreshold=${m.alphaThreshold} 巢狀層=${m.nestingDepth} active=${m.active}/${m.activeInHierarchy} enabled=${m.enabled} group=${m.groupIndex} 相機可見=${m.renderedByCamera}`);
        lines.push(`      材質 main/enable/exit/clear=${m.materials.main}/${m.materials.enable}/${m.materials.exit}/${m.materials.clear} | 同節點渲染元件=${m.sameNodeRenderComponents.length ? m.sameNodeRenderComponents.join(',') : '無'} | 子樹渲染元件=${m.descendantRenderComponents}`);
        if (m.spriteFrame) {
            lines.push(`      spriteFrame=${m.spriteFrame.name || m.spriteFrame.uuid} loaded=${m.spriteFrame.loaded} texture=${m.spriteFrame.texture ? (m.spriteFrame.texture.name || m.spriteFrame.texture.uuid) + ' ' + m.spriteFrame.texture.width + 'x' + m.spriteFrame.texture.height + ' atlas=' + m.spriteFrame.texture.isDynamicAtlas + ' rt=' + m.spriteFrame.texture.isRenderTexture : 'null'} 貼圖一致=${m.maskTextureMatchesSpriteFrame}`);
        }
        if (m.stencil && m.stencil.enable) {
            const st = m.stencil.enable;
            lines.push(`      enable材質模板: test=${st.test} func=${st.func} ref=${st.ref} readMask=${st.readMask} writeMask=${st.writeMask} ops=${st.failOp}/${st.zFailOp}/${st.zPassOp}`);
        }
    });
    if (s.lastFrameTrace && s.lastFrameTrace.length) {
        lines.push('上一幀 stencil 呼叫序列:');
        s.lastFrameTrace.forEach((t: string) => lines.push(`  ${t}`));
    }
    if (report.warnings.length) {
        lines.push('⚠ 告警:');
        report.warnings.forEach((w: string) => lines.push(`  - ${w}`));
    } else {
        lines.push('未發現模板緩衝/材質層面的硬性異常。若畫面仍然異常，請對比普通瀏覽器預覽，並對同一場景執行 __mcpMaskDiag() 比對報告。');
    }
    lines.push('===========================================================');
    return lines.join('\n');
}

/**
 * 初始化：只做靜默準備（綁定幀事件 + 掛載 stencil 旁路記錄器），預設不向主控台輸出任何日誌。
 * 診斷報告僅在顯式呼叫 __mcpMaskDiag() 時輸出。
 * 注意：絕不主動呼叫 canvas.getContext()，避免搶在引擎之前用預設屬性（stencil:false）建立上下文。
 */
export function initMaskDiagnostics() {
    safe(() => getStore());
    // 靜默輪詢：綁定 director 幀事件 + 掛載唯讀 stencil 記錄器
    const timer = setInterval(() => {
        safe(() => bindDirectorFrames());
        const eng = getEngine();
        if (eng && eng.director && !state.gl) {
            const gl = safe(() => (window.__mcpGLContext || (eng.game && eng.game._renderContext)), null);
            if (gl) installMaskDiagnostics(gl);
        }
    }, 1000);
    // 30 秒後停止主動輪詢（已掛載的記錄器與手動介面繼續可用）
    setTimeout(() => {
        try { clearInterval(timer); } catch (e) { }
    }, 30000);

    safe(() => {
        window.__mcpMaskDiag = function (print = true) {
            const report = collectMaskReport();
            if (print) {
                try { console.log('[McpMaskDiag]\n' + formatMaskReport(report)); } catch (e) { }
            }
            return JSON.stringify(report);
        };
        window.__mcpMaskDiagRestore = restoreMaskDiagnostics;
        window.__mcpMaskDiagHelp = function () {
            console.log('[McpMaskDiag] 可用命令：\n' +
                '  __mcpMaskDiag()        - 列印並回傳完整遮罩診斷報告(JSON)\n' +
                '  __mcpDisableGLHooks()  - 還原本插件全部 WebGL Hook（A/B 排查）\n' +
                '  __mcpGLHookStatus()    - 檢視 Hook 狀態\n' +
                '  __mcpMaskDiagRestore() - 僅還原 stencil 旁路記錄器');
        };
    });
}

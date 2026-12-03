// @ts-nocheck
import { Logger } from './logger';
import { getCcEngine } from './engine-helper';

export function initPicker() {
    window.__mcpNodePicker = {
        isActive: false,
        _onMouseMove: null,
        _onClick: null,
        _onKeyDown: null,

        enable: function () {
            const self = this;
            if (self.isActive) return;
            self.isActive = true;
            Logger.log("[Node Picker] 拾取模式已開啟 🎯");

            // 部署 DOM 級阻擊探針，免疫全部 Cocos 渲染管線錯誤
            if (!document.getElementById('__mcp_cursor_tracker')) {
                const tracker = document.createElement('div');
                tracker.id = '__mcp_cursor_tracker';
                tracker.style.position = 'fixed';
                tracker.style.zIndex = '2147483647';
                tracker.style.pointerEvents = 'none';
                tracker.style.width = '8px';
                tracker.style.height = '8px';
                tracker.style.borderRadius = '50%';
                tracker.style.backgroundColor = 'rgba(255, 0, 0, 0.8)';
                tracker.style.border = '1px solid white';
                tracker.style.transform = 'translate(-50%, -50%)';
                tracker.style.boxShadow = '0 0 5px rgba(255,0,0,1)';
                // 使用 shadowDOM 或者最外層 body 避免被遊戲 canvas 截斷
                document.body.appendChild(tracker);
            }

            self._lastMoveTime = 0;
            self._lastHoverUuid = null;

            self._onMouseMove = function (e) {
                if (!self.isActive) return;

                // 即時同步原生探針
                const tracker = document.getElementById('__mcp_cursor_tracker');
                if (tracker) {
                    tracker.style.left = e.clientX + 'px';
                    tracker.style.top = e.clientY + 'px';
                }
                // 節流，50ms一次
                const now = Date.now();
                if (now - self._lastMoveTime < 50) return;
                self._lastMoveTime = now;

                const hitNode = self.hitTest(e.clientX, e.clientY);
                const hitUuid = hitNode ? (hitNode.uuid || hitNode.id) : null;

                // 不再列印高頻的 Hover 日誌
                if (hitUuid !== self._lastHoverUuid) {
                    self._lastHoverUuid = hitUuid;
                }

                if (hitUuid && window.__mcpCrawler) {
                    window.__mcpCrawler.setHoverTarget(hitUuid);
                } else if (window.__mcpCrawler) {
                    window.__mcpCrawler.setHoverTarget(null);
                }
            };

            self._onClick = function (e) {
                if (!self.isActive) return;
                // 強制阻止實體攔截被別的 Input Manager 搶佔
                e.stopPropagation();
                e.preventDefault();
                if (typeof e.stopImmediatePropagation === 'function') {
                    e.stopImmediatePropagation();
                }

                // 僅在 click 或 mouseup 確認拾取
                if (e.type === 'mousedown') return;

                const hitNode = self.hitTest(e.clientX, e.clientY); // 除錯完畢，關閉 isDebug
                let hitUuid: string | null = null;
                if (hitNode) {
                    hitUuid = hitNode.uuid || hitNode.id;
                }

                Logger.log(`[Picker Trigger] 滑鼠點擊完成，決議拋出的 hitUuid 值為: ${hitUuid || 'null'} (Node: ${hitNode ? hitNode.name : 'Unknown'})`);

                // 同步持久化高亮框焦點
                if (window.__mcpCrawler && window.__mcpCrawler.setSelectionTarget) {
                    window.__mcpCrawler.setSelectionTarget(hitUuid);
                }

                // 強制發送無差別 IPC 閉環，確保面板按鈕能正確復位
                if (window.__mcpInspector && window.__mcpInspector.sendNodeSelected) {
                    Logger.log(`[Selection-Debug] Trigger: Probe-Picker-sendNodeSelected | HitUuid: ${hitUuid || 'null'} | Broadcasting to IPC channel...`);
                    window.__mcpInspector.sendNodeSelected(hitUuid || '');
                }

                self.disable();
            };

            self._onKeyDown = function (e) {
                if (e.key === 'Escape') {
                    if (window.__mcpInspector && window.__mcpInspector.sendNodeSelected) {
                        window.__mcpInspector.sendNodeSelected('');
                    }
                    self.disable();
                }
            };

            // 使用 document.documentElement 綁定在最頂層擷取，防止被任意阻止
            document.documentElement.addEventListener('mousemove', self._onMouseMove, true);
            document.documentElement.addEventListener('mousedown', self._onClick, true);
            document.documentElement.addEventListener('mouseup', self._onClick, true);
            document.documentElement.addEventListener('click', self._onClick, true);
            document.documentElement.addEventListener('keydown', self._onKeyDown, true);
        },

        disable: function () {
            const self = this;
            if (!self.isActive) return;
            self.isActive = false;
            Logger.log("[Node Picker] 拾取模式已關閉 🛑");

            const tracker = document.getElementById('__mcp_cursor_tracker');
            if (tracker && tracker.parentNode) {
                tracker.parentNode.removeChild(tracker);
            }

            if (self._onMouseMove) document.documentElement.removeEventListener('mousemove', self._onMouseMove, true);
            if (self._onClick) {
                document.documentElement.removeEventListener('mousedown', self._onClick, true);
                document.documentElement.removeEventListener('mouseup', self._onClick, true);
                document.documentElement.removeEventListener('click', self._onClick, true);
            }
            if (self._onKeyDown) document.documentElement.removeEventListener('keydown', self._onKeyDown, true);

            if (window.__mcpCrawler) {
                window.__mcpCrawler.setHoverTarget(null);
            }
        },

        hitTest: function (clientX, clientY) {
            const eng = getCcEngine();
            if (!eng || !eng.director || !eng.view) return null;
            const scene = eng.director.getScene();
            if (!scene) return null;

            // DOM座標換算到邏輯螢幕座標 screenPt
            const canvas = document.getElementById('GameCanvas');
            const rect = canvas ? canvas.getBoundingClientRect() : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight, width: window.innerWidth, height: window.innerHeight };

            const frameSize = eng.view.getFrameSize();
            const visibleOrigin = eng.view.getVisibleOrigin ? eng.view.getVisibleOrigin() : { x: 0, y: 0 };
            const visibleSize = eng.view.getVisibleSize ? eng.view.getVisibleSize() : { width: frameSize.width, height: frameSize.height };

            // DOM 座標換算到邏輯螢幕座標，使用引擎標準 API 補償 viewport 偏移
            const x = visibleOrigin.x + (clientX - rect.left) * (visibleSize.width / rect.width);
            const y = visibleOrigin.y + (rect.bottom - clientY) * (visibleSize.height / rect.height);
            const screenPt = eng.v2(x, y);

            let cameras = [];
            if (eng.Camera && eng.Camera.cameras) {
                cameras = eng.Camera.cameras;
            }

            // 過濾並排序相機 (排除高亮專用攝影機)
            const validCameras = [];
            for (let i = 0; i < cameras.length; i++) {
                if (cameras[i].node && cameras[i].node.name === 'InspectorCamera') continue;
                validCameras.push(cameras[i]);
            }
            
            // 按照 depth 降序排序，確保最頂層的相機最先發射射線
            const sortedCameras = validCameras.sort(function (a, b) { return b.depth - a.depth; });
            if (sortedCameras.length === 0) return null;

            // 遞迴攔截探測
            function walkSceneForCamera(node, camera, worldPos, depth = 0, parentValidated = false) {
                if (eng.Scene && node instanceof eng.Scene) {
                    const children = node.children;
                    for (let i = children.length - 1; i >= 0; i--) {
                        let hitChild = walkSceneForCamera(children[i], camera, worldPos, depth + 1, parentValidated);
                        if (hitChild) return hitChild;
                    }
                    return null;
                }

                try {
                    if (node.activeInHierarchy === false || node.active === false) return null;
                    if (node.opacity === 0 || (node.color && node.color.a === 0)) return null;
                    if (node.scale === 0 || node.scaleX === 0 || node.scaleY === 0) return null;
                } catch (e) { return null; }

                if (node.name === '__mcp_hover_overlay__' || node.name === '__mcp_select_overlay__') return null;

                // 逆後序遍歷子代（視覺上的從上往下探索）
                const children = node.children;

                // 核心：基於基因繼承預判子輩的 parentValidated 歸屬權限
                let isNodeValidated = (camera.cullingMask & (1 << node.groupIndex)) !== 0;
                let passCheck = false;

                if (isNodeValidated) {
                    passCheck = true; // 1. 攝影機直接命中合法組
                } else if (node.groupIndex === 0 && parentValidated) {
                    passCheck = true; // 2. 屬於 default 預設組且父輩曾合法，獲得連帶特權
                }

                if (children && children.length > 0) {
                    for (let i = children.length - 1; i >= 0; i--) {
                        let hitChild = walkSceneForCamera(children[i], camera, worldPos, depth + 1, passCheck);
                        if (hitChild) return hitChild;
                    }
                }

                // 子樹沒被選中，接下來看自己
                try {
                    // 必須滿足校驗才能選自己！
                    if (!passCheck) {
                        return null; 
                    }
                } catch (e) { return null; }

                // 實體校驗邏輯
                if (node.width > 0 && node.height > 0) {
                    let hasRenderComp = false;

                    if (node._components) {
                        for (let k = 0; k < node._components.length; k++) {
                            const comp = node._components[k];
                            if (comp && comp.enabled === false) continue;
                            
                            let compName = '';
                            if (comp.constructor && comp.constructor.name) {
                                compName = comp.constructor.name;
                            } else if (comp.name) {
                                compName = comp.name;
                            }
                            
                            // 排除隱形遮罩元件與物件組空殼
                            if (compName.indexOf('Mask') > -1 || compName.indexOf('TiledObjectGroup') > -1) continue;

                            const isRender = (eng.RenderComponent && comp instanceof eng.RenderComponent) ||
                                (compName.indexOf('Sprite') > -1 || compName.indexOf('Label') > -1 ||
                                    compName.indexOf('RichText') > -1 || compName.indexOf('Graphics') > -1 ||
                                    compName.indexOf('Skeleton') > -1 || compName.indexOf('Particle') > -1 ||
                                    compName.indexOf('Mesh') > -1 || compName.indexOf('VideoPlayer') > -1 ||
                                    compName.indexOf('WebView') > -1 || compName.indexOf('UIStaticBatch') > -1 ||
                                    compName.indexOf('Spine') > -1 || compName.indexOf('DragonBones') > -1 ||
                                    compName.indexOf('Tiled') > -1 || compName.indexOf('Light') > -1 || 
                                    compName.indexOf('MotionStreak') > -1);

                            const isInteractive = compName.indexOf('Button') > -1 ||
                                compName.indexOf('Toggle') > -1 ||
                                compName.indexOf('Slider') > -1 ||
                                compName.indexOf('ScrollView') > -1 ||
                                compName.indexOf('BlockInputEvents') > -1 ||
                                compName.indexOf('EditBox') > -1;
                                    
                            if (isRender || isInteractive) {
                                if (compName.indexOf('Sprite') > -1 && (!comp.spriteFrame && !comp._spriteFrame)) continue;
                                if ((compName.indexOf('Label') > -1 && compName === 'cc.Label') && (!comp.string || comp.string === '')) continue;
                                if (compName.indexOf('RichText') > -1 && (!comp.string || comp.string === '')) continue;
                                hasRenderComp = true;
                                break;
                            }
                        }
                    }

                    if (!hasRenderComp) {
                        return null;
                    }

                    if (typeof node.convertToNodeSpaceAR === 'function') {
                        const localPt = node.convertToNodeSpaceAR(worldPos);
                        const ax = node.anchorX !== undefined ? node.anchorX : 0.5;
                        const ay = node.anchorY !== undefined ? node.anchorY : 0.5;

                        const rectTest = eng.rect(-ax * node.width, -ay * node.height, node.width, node.height);
                        if (rectTest.contains(localPt)) {
                            return node;
                        }
                    }
                }
                
                return null;
            }

            // 攝影機降序發牌 (Camera Loop) -> Camera-First Raycast
            for (let c = 0; c < sortedCameras.length; c++) {
                const camera = sortedCameras[c];
                if (camera.enabled === false) continue;

                if (typeof camera.getScreenToWorldPoint !== 'function') continue;

                // 直接生成最受相機透視、位移、DPR、Viewport影響的最還原的專屬射線點
                const worldPos = camera.getScreenToWorldPoint(screenPt);
                if (!worldPos) continue;

                // 向該相機的業務範圍發射專屬探尋，尋找其管轄下可發生阻攔的最近節點
                let hitNode = walkSceneForCamera(scene, camera, worldPos, 0, false);
                if (hitNode) {
                    Logger.log(`[Picker Result] 攝影機層級攔截回應！選取目標 = ${hitNode.name}，所屬攝影機 = ${camera.node ? camera.node.name : 'Unknown'}`);
                    return hitNode;
                }
            }
            return null;
        }
    };
}

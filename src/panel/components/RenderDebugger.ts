const { ref, watch, onMounted, onUnmounted } = require('vue');
declare const Editor: any;

export const RenderDebugger = {
    template: `
        <div style="padding: 0; color: #eee; font-family: sans-serif; display: flex; flex-direction: column; height: 100%; box-sizing: border-box;">
            <!-- 標頭控制列 -->
            <div style="flex-shrink: 0; margin-bottom: 5px; display: flex; align-items: flex-start; justify-content: flex-end; flex-wrap: wrap; gap: 10px;">
                <div style="display: flex; gap: 10px; flex-wrap: wrap; flex: 1 1 auto; justify-content: flex-end;">
                    <label v-if="!isFrozen" style="display: flex; align-items: center; cursor: pointer; background: #222; padding: 6px 12px; border-radius: 4px; border: 1px solid #555;">
                        <input type="checkbox" v-model="isCapturing" style="margin-right: 8px;" />
                        <span style="font-size: var(--base-font-size, 13px); font-weight: bold;" :style="{ color: isCapturing ? '#4caf50' : '#ccc' }">
                            {{ isCapturing ? '偵聽中' : '開啟偵聽' }}
                        </span>
                    </label>
                    <button @click="toggleFreeze" :disabled="!latestSnapshot && !isFrozen"
                            :style="{ background: isFrozen ? '#e65100' : (latestSnapshot ? '#1976d2' : '#333'), color: '#fff', border: '1px solid #555', padding: '6px 12px', borderRadius: '4px', cursor: (latestSnapshot||isFrozen) ? 'pointer' : 'not-allowed', fontWeight: 'bold' }">
                        {{ isFrozen ? '⏸ 恢復嗅探' : '⏺ 擷取目前幀' }}
                    </button>
                    <button v-if="!isFrozen" @click="clearLogs" style="padding: 6px 12px; background: #444; color: #fff; border: 1px solid #555; border-radius: 4px; cursor: pointer; font-size: calc(var(--base-font-size, 13px) - 1px);">
                        🗑 清空記錄
                    </button>
                </div>
            </div>

            <!-- 資料列表視圖 (未凍結時顯示動態斷批斷點) -->
            <div v-show="!isFrozen" style="flex: 1; min-height: 0; border: 1px solid #333; background: #1a1a1c; overflow-y: auto; border-radius: 4px;">
                <table style="width: 100%; min-width: 500px; border-collapse: collapse; font-size: calc(var(--base-font-size, 13px) - 1px); text-align: left;">
                    <thead style="position: sticky; top: 0; background: #2a2a2a; color: #ccc; z-index: 10;">
                        <tr>
                            <th style="padding: 6px;">打斷節點</th>
                            <th style="padding: 6px;">上游節點</th>
                            <th style="padding: 6px;">斷批特徵原因</th>
                            <th style="padding: 6px; width: 60px;">頻次</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="record in batchBreakRecords" :key="record.hashKey" style="border-bottom: 1px dashed #333;">
                            <td style="padding: 6px; color: #ff5252; font-weight: bold;">
                                {{ record.culprit }}
                                <span v-if="record.culpritId" @click="locateNode(record.culpritId)" style="cursor: pointer; margin-left: 4px; border: 1px solid #ff5252; padding: 0 4px; border-radius: 3px; font-size: calc(var(--base-font-size, 13px) - 3px); opacity: 0.8;" title="點擊定位節點">📌</span>
                            </td>
                            <td style="padding: 6px; color: #81d4fa;">
                                {{ record.victim }}
                                <span v-if="record.victimId" @click="locateNode(record.victimId)" style="cursor: pointer; margin-left: 4px; border: 1px solid #81d4fa; padding: 0 4px; border-radius: 3px; font-size: calc(var(--base-font-size, 13px) - 3px); opacity: 0.8;" title="點擊定位節點">📌</span>
                            </td>
                            <td style="padding: 6px; color: #e0e0e0;">
                                <div v-for="(rs, idx) in record.reasons" :key="idx" style="margin-bottom: 2px;">• {{ rs }}</div>
                            </td>
                            <td style="padding: 6px;">
                                <span style="background: #e65100; color: #fff; padding: 2px 6px; border-radius: 10px; font-size: calc(var(--base-font-size, 13px) - 2px);">
                                    x{{ record.hitCount }}
                                </span>
                            </td>
                        </tr>
                        <tr v-if="batchBreakRecords.length === 0">
                            <td colspan="4" style="text-align: center; padding: 30px; color: #666;">
                                {{ isCapturing ? '偵聽中... 尚未擷取到斷批事件' : '請開啟探針診斷開關開始擷取' }}
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <!-- 全景三欄佈局區 (快照凍結時顯示) -->
            <div v-if="isFrozen && frozenSnapshot" style="flex: 1; min-height: 0; display: flex; flex-wrap: wrap; gap: 10px; overflow-y: auto; overflow-x: hidden; margin-top: 5px; align-content: flex-start;">
                <!-- 左側：渲染工序拆解 -->
                <div style="flex: 1 1 200px; min-height: 250px; background: #1a1a1c; border: 1px solid #333; border-radius: 4px; display: flex; flex-direction: column; overflow: hidden;">
                    <div style="background: #2a2a2a; padding: 6px 10px; font-weight: bold; font-size: calc(var(--base-font-size, 13px) - 1px); flex-shrink: 0; border-bottom: 1px solid #333;">
                        渲染佇列 ({{ frozenSnapshot.totalDrawCalls }} DCs)
                    </div>
                    <div style="flex: 1; overflow-y: auto; overflow-x: hidden; padding: 5px;" ref="drawCallListDOM">
                        <div v-for="(dc, dcIdx) in frozenSnapshot.drawCalls" :key="'dc_'+dcIdx" style="margin-bottom: 4px;">
                            <div @click="selectDrawCall(dcIdx)" 
                                 :style="{ background: selectedDrawCallIndex === dcIdx ? '#0277bd' : '#222', padding: '6px 8px', cursor: 'pointer', borderRadius: '3px', border: '1px solid #444', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }">
                                <div>
                                    <span style="color: #4fc3f7; font-weight: bold; margin-right: 5px; font-size: calc(var(--base-font-size, 13px) - 1px);">DrawCall #{{ dcIdx }}</span>
                                </div>
                                <span style="font-size: calc(var(--base-font-size, 13px) - 3px); color: #aaa; background: rgba(0,0,0,0.5); padding: 2px 4px; border-radius: 3px;">Idx: {{ dc.indicesCount }}</span>
                            </div>
                            
                            <!-- Command List (只在選取該 DrawCall 時觸發展開) -->
                            <div v-if="selectedDrawCallIndex === dcIdx && dc.commands && dc.commands.length > 0" style="margin-top: 2px; padding-left: 10px; border-left: 2px solid #444;">
                                <div v-for="(cmd, cmdIdx) in dc.commands" :key="'cmd_'+cmdIdx"
                                     @click.stop="selectCommand(dcIdx, cmdIdx)"
                                     :style="{ background: selectedCommandIndex === cmdIdx ? '#455a64' : 'transparent', padding: '4px 6px', cursor: 'pointer', borderRadius: '2px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #333' }">
                                     <div style="display: flex; align-items: center; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;">
                                         <span style="color: #ffb74d; margin-right: 6px; font-size: calc(var(--base-font-size, 13px) - 1px);" v-if="cmd.type.includes('Sprite')">🖼️</span>
                                         <span style="color: #64b5f6; margin-right: 6px; font-size: calc(var(--base-font-size, 13px) - 1px);" v-else-if="cmd.type.includes('Label')">🅰️</span>
                                         <span style="color: #81c784; margin-right: 6px; font-size: calc(var(--base-font-size, 13px) - 1px);" v-else-if="cmd.type.includes('Graphics')">🖌️</span>
                                         <span style="color: #ba68c8; margin-right: 6px; font-size: calc(var(--base-font-size, 13px) - 1px);" v-else>🧩</span>
                                         <span style="font-size: calc(var(--base-font-size, 13px) - 2px); color: #eee;" :title="cmd.name">{{ cmd.name }}</span>
                                     </div>
                                     <!-- 📌 溯源定位按鈕 -->
                                     <span v-if="cmd.nodeUuid" @click.stop="locateNode(cmd.nodeUuid)" style="cursor: pointer; margin-left: 4px; border: 1px solid #555; padding: 0 4px; border-radius: 3px; font-size: calc(var(--base-font-size, 13px) - 3px); background: #333; opacity: 0.8;" title="在節點樹中定位">📌</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 中央：離屏重繪畫布 -->
                <div style="flex: 2 1 300px; min-height: 300px; background: #000; border: 1px solid #333; border-radius: 4px; display: flex; flex-direction: column; overflow: hidden;">
                    <div style="background: #2a2a2a; padding: 6px 10px; font-weight: bold; font-size: calc(var(--base-font-size, 13px) - 1px); flex-shrink: 0; border-bottom: 1px solid #333; display: flex; justify-content: space-between; align-items: center;">
                        <span style="color: #66bb6a;">單步圖傳</span>
                        <div style="display: flex; gap: 4px;">
                            <button @click="replayStep('prev')" style="background: #444; color: #fff; border: 0; cursor: pointer; padding: 2px 6px; border-radius: 2px;">👈</button>
                            <button @click="replayStep('next')" style="background: #444; color: #fff; border: 0; cursor: pointer; padding: 2px 6px; border-radius: 2px;">👉</button>
                        </div>
                    </div>
                    <div style="flex: 1; display: flex; align-items: center; justify-content: center; position: relative;">
                         <img v-if="replayImageData" :src="replayImageData" style="max-width: 100%; max-height: 100%; object-fit: contain;" />
                         <span v-else style="color: #444; font-size: var(--base-font-size, 13px); font-weight: bold;">( 尚未掛載遊戲底層回讀演算法 )</span>
                    </div>
                </div>

                <!-- 右側：管線明細 -->
                <div style="flex: 1 1 200px; min-height: 250px; background: #1a1a1c; border: 1px solid #333; border-radius: 4px; display: flex; flex-direction: column; overflow: hidden;">
                    <div style="background: #2a2a2a; padding: 6px 10px; font-weight: bold; font-size: calc(var(--base-font-size, 13px) - 1px); flex-shrink: 0; border-bottom: 1px solid #333; color: #ffa726;">
                        批次參數明細
                    </div>
                    <div style="flex: 1; overflow-y: auto; padding: 10px; font-size: calc(var(--base-font-size, 13px) - 1px); color: #ccc;">
                        <div v-if="selectedDrawCallIndex > -1 && frozenSnapshot.drawCalls[selectedDrawCallIndex]">
                            <!-- DrawCall Level Details -->
                            <div v-if="selectedCommandIndex === -1">
                                <h4 style="margin: 0 0 10px 0; color: #4fc3f7; border-bottom: 1px solid #333; padding-bottom: 5px;">DrawCall #{{ selectedDrawCallIndex }} 全域狀態</h4>
                                <div style="margin-bottom: 10px;">
                                    <div style="color: #888; margin-bottom: 2px;">實體類型</div>
                                    <div style="background: #111; padding: 4px 6px; border-radius: 3px;">{{ frozenSnapshot.drawCalls[selectedDrawCallIndex].primitiveType === 4 ? 'PT_TRIANGLES' : 'UNKNOWN' }}</div>
                                </div>
                                <div style="margin-bottom: 10px;">
                                    <div style="color: #888; margin-bottom: 2px;">填充索引數</div>
                                    <div style="background: #111; padding: 4px 6px; border-radius: 3px; color: #69f0ae;">{{ frozenSnapshot.drawCalls[selectedDrawCallIndex].indiceCount }}</div>
                                </div>
                                <div style="margin-bottom: 10px;">
                                    <div style="color: #888; margin-bottom: 2px;">預估頂點數</div>
                                    <div style="background: #111; padding: 4px 6px; border-radius: 3px;">~{{ frozenSnapshot.drawCalls[selectedDrawCallIndex].vertexCount }}</div>
                                </div>
                                <div style="margin-bottom: 10px;">
                                    <div style="color: #888; margin-bottom: 2px;">合計合併指令</div>
                                    <div style="background: #111; padding: 4px 6px; border-radius: 3px;">{{ frozenSnapshot.drawCalls[selectedDrawCallIndex].commands ? frozenSnapshot.drawCalls[selectedDrawCallIndex].commands.length : 0 }} 個</div>
                                </div>
                            </div>
                            <!-- Command Level Details -->
                            <div v-else-if="frozenSnapshot.drawCalls[selectedDrawCallIndex].commands[selectedCommandIndex]">
                                <h4 style="margin: 0 0 10px 0; color: #ffb74d; border-bottom: 1px solid #333; padding-bottom: 5px;">Command #{{ selectedCommandIndex }} 獨立狀態</h4>
                                <div style="margin-bottom: 10px;">
                                    <div style="color: #888; margin-bottom: 2px;">指令類型</div>
                                    <div style="background: #111; padding: 4px 6px; border-radius: 3px; color: #e1bee7;">{{ frozenSnapshot.drawCalls[selectedDrawCallIndex].commands[selectedCommandIndex].type }}</div>
                                </div>
                                <div style="margin-bottom: 10px;">
                                    <div style="color: #888; margin-bottom: 2px;">節點名稱</div>
                                    <div style="background: #111; padding: 4px 6px; border-radius: 3px; word-break: break-all;">{{ frozenSnapshot.drawCalls[selectedDrawCallIndex].commands[selectedCommandIndex].name }}</div>
                                </div>
                                <div style="margin-bottom: 10px;">
                                    <div style="color: #888; margin-bottom: 2px;">材質雜湊</div>
                                    <div style="background: #111; padding: 4px 6px; border-radius: 3px; font-family: monospace;">{{ frozenSnapshot.drawCalls[selectedDrawCallIndex].commands[selectedCommandIndex].materialHash }}</div>
                                </div>
                                <div style="margin-bottom: 10px; display: flex; gap: 10px;">
                                    <div style="flex: 1;">
                                        <div style="color: #888; margin-bottom: 2px;">Blend Src</div>
                                        <div style="background: #111; padding: 4px 6px; border-radius: 3px;">{{ formatBlend(frozenSnapshot.drawCalls[selectedDrawCallIndex].commands[selectedCommandIndex].blendSrc) }}</div>
                                    </div>
                                    <div style="flex: 1;">
                                        <div style="color: #888; margin-bottom: 2px;">Blend Dst</div>
                                        <div style="background: #111; padding: 4px 6px; border-radius: 3px;">{{ formatBlend(frozenSnapshot.drawCalls[selectedDrawCallIndex].commands[selectedCommandIndex].blendDst) }}</div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div v-else style="color: #555; text-align: center; margin-top: 30px;">
                            請在左側選擇一個 DrawCall<br/>或展開檢視內部 Command
                        </div>
                    </div>
                </div>
            </div>

        <!-- 底層資料嗅探 (小橫條) -->
            <div v-if="!isFrozen" style="flex-shrink: 0; padding: 8px 12px; background: #222; border-top: 2px solid #333; margin-top: 10px; border-radius: 4px;">
                <h4 style="margin: 0 0 8px 0; color: #4caf50; font-size: var(--base-font-size, 13px);">[即時幀快照通道 (底層資料嗅探)]</h4>
                <div v-if="latestSnapshot" style="color: #00ffcc; font-size: calc(var(--base-font-size, 13px) - 1px); line-height: 1.5;">
                    ✅ <strong>接收到渲染管線重組快照！</strong><br/>
                    • 目前幀號: <span style="color:#fff">{{ latestSnapshot.frameId }}</span><br/>
                    • 遊戲內共收集到 <span style="background: #e65100; color: #fff; padding: 1px 4px; border-radius: 4px;">{{ latestSnapshot.drawCalls.reduce((s, dc) => s + (dc.commands ? dc.commands.length : 0), 0) }}</span> 個 RenderCommand (渲染指令)<br/>
                    • 最終實體打包為 <span style="background: #1976d2; color: #fff; padding: 1px 4px; border-radius: 4px;">{{ latestSnapshot.drawCalls.length }}</span> 個 GPU DrawCall<br/>
                    • 時間戳: <span style="color:#888">{{ latestSnapshot.timestamp }}</span>
                </div>
                <div v-else style="color: #888; font-size: calc(var(--base-font-size, 13px) - 1px); font-style: italic;">
                    ⏳ 正在等待引擎掛鉤回傳每幀快照，請確保遊戲處於執行狀態...
                </div>
            </div>
        </div>
    `,
    emits: ['toggle', 'locate-node'],
    setup(props: any, { emit }: any) {
        const isCapturing = ref(false);
        const batchBreakRecords = ref([]);
        const totalHits = ref(0);
        const latestSnapshot = ref(null);

        const clearLogs = () => {
            batchBreakRecords.value = [];
            totalHits.value = 0;
            latestSnapshot.value = null;
        };

        const locateNode = (id: string) => {
            if (id) emit('locate-node', id);
        };

        const isFrozen = ref(false);
        const frozenSnapshot = ref(null as any);
        const selectedDrawCallIndex = ref(-1);
        const selectedCommandIndex = ref(-1);
        const replayImageData = ref('');
        const drawCallListDOM = ref(null);

        const scrollToSelectedDrawCall = (idx: number) => {
            setTimeout(() => {
                if (drawCallListDOM.value && drawCallListDOM.value.children[idx]) {
                    drawCallListDOM.value.children[idx].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
            }, 50);
        };

        const formatBlend = (val: any) => {
            if (val === undefined || val === null) return 'N/A';
            const dict = {
                0: 'ZERO', 1: 'ONE', 768: 'SRC_COLOR', 769: 'ONE_MINUS_SRC_COLOR',
                770: 'SRC_ALPHA', 771: 'ONE_MINUS_SRC_ALPHA', 772: 'DST_ALPHA',
                773: 'ONE_MINUS_DST_ALPHA', 774: 'DST_COLOR', 775: 'ONE_MINUS_DST_COLOR',
                776: 'SRC_ALPHA_SATURATE'
            } as any;
            const res = dict[val];
            return res ? res : val;
        };

        const toggleFreeze = () => {
            if (isFrozen.value) {
                isFrozen.value = false;
                frozenSnapshot.value = null;
                selectedDrawCallIndex.value = -1;
                selectedCommandIndex.value = -1;
                replayImageData.value = '';
                // 告知探針解除由於重繪導致的暫停與限制
                try {
                    if (typeof window.dispatchEvent === 'function') {
                        window.dispatchEvent(new CustomEvent('render-debugger:send-macro', {
                            detail: `if(window.__mcpRenderDebuggerHook) { window.__mcpRenderDebuggerHook._replayLimit = -1; var eng = window.cc || window.editorEngine; if(eng && eng.director) { eng.director.mainLoop(eng.director._deltaTime); } }`
                        }));
                    }
                } catch (err) {}
            } else {
                if (latestSnapshot.value) {
                    isFrozen.value = true;
                    frozenSnapshot.value = JSON.parse(JSON.stringify(latestSnapshot.value));
                    selectedDrawCallIndex.value = frozenSnapshot.value.drawCalls.length > 0 ? 0 : -1;
                    triggerBackendStep();
                }
            }
        };

        const selectDrawCall = (idx: number) => {
            selectedDrawCallIndex.value = idx;
            selectedCommandIndex.value = -1;
            triggerBackendStep();
            scrollToSelectedDrawCall(idx);
        };

        const selectCommand = (dcIdx: number, cmdIdx: number) => {
            selectedDrawCallIndex.value = dcIdx;
            selectedCommandIndex.value = cmdIdx;
            triggerBackendStep();
        };

        const replayStep = (dir: 'next'|'prev') => {
            if (!frozenSnapshot.value || selectedDrawCallIndex.value === -1) return;
            const len = frozenSnapshot.value.drawCalls.length;
            if (dir === 'next' && selectedDrawCallIndex.value < len - 1) {
                selectedDrawCallIndex.value++;
            } else if (dir === 'prev' && selectedDrawCallIndex.value > 0) {
                selectedDrawCallIndex.value--;
            }
            triggerBackendStep();
            scrollToSelectedDrawCall(selectedDrawCallIndex.value);
        };

        let debounceTimer: any = null;
        const triggerBackendStep = () => {
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                console.log(`[Vue] 請求 Backend 回放至 DrawCall #${selectedDrawCallIndex.value}`);
                try {
                    if (typeof window.dispatchEvent === 'function') {
                        window.dispatchEvent(new CustomEvent('render-debugger:send-macro', {
                            detail: `if(window.__mcpRenderDebuggerHook) window.__mcpRenderDebuggerHook.stepToDrawCall(${selectedDrawCallIndex.value}, ${JSON.stringify(frozenSnapshot.value)});`
                        }));
                    }
                } catch (err) {}
            }, 100);
        };

        const onPayloadReceived = (e: any) => {
            const payload = e.detail;
            if (!payload || !payload.data) return;

            // 攔截新型快照資料 (隨時更新，不受診斷開關限制)
            if (payload.type === 'render-debugger:snapshot') {
                latestSnapshot.value = payload.data;
                return;
            }

            // 攔截反發回來的 Base64 重繪畫布
            if (payload.type === 'render-debugger:replay-result') {
                replayImageData.value = payload.data;
                return;
            }

            if (!isCapturing.value || isFrozen.value) return;

            const { culprit, culpritId, victim, victimId, reasons } = payload.data;
            const reasonsStr = (reasons || []).join('#');
            const hashKey = culprit + '||' + victim + '||' + reasonsStr;

            // 尋找去重記錄
            const existing = batchBreakRecords.value.find((r: any) => r.hashKey === hashKey);
            
            if (existing) {
                existing.hitCount++;
            } else {
                // 如果數量超過 200 條，保護性摘除最早的
                if (batchBreakRecords.value.length >= 200) {
                    batchBreakRecords.value.shift();
                }
                batchBreakRecords.value.push({
                    hashKey,
                    culprit,
                    culpritId,
                    victim,
                    victimId,
                    reasons: reasons || [],
                    hitCount: 1
                } as never);
            }
            totalHits.value++;
        };

        onMounted(() => {
            window.addEventListener('render-debugger-payload', onPayloadReceived as EventListener);
        });

        onUnmounted(() => {
            window.removeEventListener('render-debugger-payload', onPayloadReceived as EventListener);
        });

        watch(isCapturing, (newVal: boolean) => {
            if (newVal) clearLogs(); // 每次重新開啟時自動清空
            emit('toggle', newVal);
        });

        return {
            drawCallListDOM,
            isCapturing,
            batchBreakRecords,
            totalHits,
            latestSnapshot,
            isFrozen,
            frozenSnapshot,
            selectedDrawCallIndex,
            selectedCommandIndex,
            replayImageData,
            clearLogs,
            locateNode,
            toggleFreeze,
            formatBlend,
            selectDrawCall,
            selectCommand,
            replayStep
        };
    }
};

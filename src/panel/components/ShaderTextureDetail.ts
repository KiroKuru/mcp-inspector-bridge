const { defineComponent, ref, computed, toRefs } = require('vue');

/**
 * 著色器與紋理綁定詳情元件
 * 展示詳細的 Shader 切換和紋理綁定統計，幫助診斷渲染效能問題
 * 支援點擊跳轉到編輯器資源管理員
 */
export const ShaderTextureDetail = defineComponent({
    name: 'ShaderTextureDetail',
    props: {
        details: {
            type: Object,
            default: () => ({
                shaderCount: 0,
                textureCount: 0,
                shaders: [],
                textures: [],
                summary: { totalShaderSwitches: 0, totalTextureBinds: 0 }
            })
        }
    },
    emits: ['locate-asset'],
    setup(props: any, { emit }: any) {
        const { details } = toRefs(props);

        const activeTab = ref('shaders');
        const sortBy = ref('perSec');

        const sortList = (arr: any[]) => {
            return [...arr].sort((a: any, b: any) => {
                if (sortBy.value === 'perSec') return (b.perSec || 0) - (a.perSec || 0) || (b.count || 0) - (a.count || 0);
                if (sortBy.value === 'perFrame') return (b.perFrame || 0) - (a.perFrame || 0) || (b.count || 0) - (a.count || 0);
                return (b.lastUsed || 0) - (a.lastUsed || 0);
            });
        };

        const sortedShaders = computed(() => sortList(details.value?.shaders || []));
        const sortedTextures = computed(() => sortList(details.value?.textures || []));

        // 長條圖基準：目前列表中的最大每秒次數
        const maxShaderPerSec = computed(() => {
            const arr = (details.value?.shaders || []) as any[];
            return Math.max(...arr.map((x: any) => x.perSec || 0), 1);
        });
        const maxTexturePerSec = computed(() => {
            const arr = (details.value?.textures || []) as any[];
            return Math.max(...arr.map((x: any) => x.perSec || 0), 1);
        });

        const formatTime = (timestamp: number) => {
            if (!timestamp) return '-';
            const now = Date.now();
            const diff = now - timestamp;
            if (diff < 1000) return '剛剛';
            if (diff < 60000) return `${Math.floor(diff / 1000)}秒前`;
            return `${Math.floor(diff / 60000)}分鐘前`;
        };

        // 跳轉到資源
        const locateAsset = (item: any) => {
            if (item && item.assetUuid) {
                emit('locate-asset', item.assetUuid);
            }
        };

        return {
            activeTab,
            sortBy,
            sortedShaders,
            sortedTextures,
            maxShaderPerSec,
            maxTexturePerSec,
            formatTime,
            locateAsset
        };
    },
    template: `
        <div class="shader-texture-detail">
            <!-- 彙總統計（即時速率） -->
            <div class="detail-summary">
                <div class="summary-item">
                    <span class="summary-label">著色器數量</span>
                    <span class="summary-value">{{ (details && details.shaderCount) || 0 }}</span>
                </div>
                <div class="summary-item">
                    <span class="summary-label">著色器切換速率</span>
                    <span class="summary-value warn">{{ (details && details.summary && details.summary.shaderPerFrame !== undefined) ? details.summary.shaderPerFrame : 0 }} 次/幀 · {{ ((details && details.summary && details.summary.shaderPerSec !== undefined) ? details.summary.shaderPerSec : 0).toLocaleString() }} 次/秒</span>
                </div>
                <div class="summary-item">
                    <span class="summary-label">紋理數量</span>
                    <span class="summary-value">{{ (details && details.textureCount) || 0 }}</span>
                </div>
                <div class="summary-item">
                    <span class="summary-label">紋理綁定速率</span>
                    <span class="summary-value warn">{{ (details && details.summary && details.summary.texturePerFrame !== undefined) ? details.summary.texturePerFrame : 0 }} 次/幀 · {{ ((details && details.summary && details.summary.texturePerSec !== undefined) ? details.summary.texturePerSec : 0).toLocaleString() }} 次/秒</span>
                </div>
            </div>

            <!-- 分頁切換 -->
            <div class="detail-tabs">
                <div :class="['detail-tab', activeTab === 'shaders' ? 'active' : '']" @click="activeTab = 'shaders'">
                    著色器切換 ({{ (details && details.shaderCount) || 0 }})
                </div>
                <div :class="['detail-tab', activeTab === 'textures' ? 'active' : '']" @click="activeTab = 'textures'">
                    紋理綁定 ({{ (details && details.textureCount) || 0 }})
                </div>
                <div class="detail-sort">
                    <span>排序:</span>
                    <select v-model="sortBy" class="sort-select">
                        <option value="perSec">按每秒次數</option>
                        <option value="perFrame">按每幀次數</option>
                        <option value="lastUsed">按最近使用</option>
                    </select>
                </div>
            </div>

            <!-- 詳情列表 -->
            <div class="detail-list">
                <!-- 著色器列表 -->
                <div v-if="activeTab === 'shaders'" class="detail-table-wrap">
                    <table class="detail-table">
                        <thead>
                            <tr>
                                <th>著色器識別碼</th>
                                <th>每幀 / 每秒 ⬇</th>
                                <th>最近使用</th>
                                <th>操作</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-for="(shader, idx) in sortedShaders" :key="idx">
                                <td class="shader-id" :title="shader.id">{{ shader.id }}</td>
                                <td>
                                    <div class="count-bar">
                                        <div class="count-fill" :style="{ width: Math.min(((shader.perSec || 0) / maxShaderPerSec) * 100, 100) + '%' }"></div>
                                        <span class="count-text">{{ shader.perFrame || 0 }} / {{ (shader.perSec || 0).toLocaleString() }}</span>
                                    </div>
                                </td>
                                <td class="time-text">{{ formatTime(shader.lastUsed) }}</td>
                                <td>
                                    <button v-if="shader.assetUuid" class="locate-btn" @click="locateAsset(shader)"
                                        :title="'在資源管理員中定位: ' + shader.assetName">🎯 定位</button>
                                    <span v-else class="no-asset">-</span>
                                </td>
                            </tr>
                            <tr v-if="sortedShaders.length === 0">
                                <td colspan="4" class="empty-row">暫無資料</td>
                            </tr>
                        </tbody>
                    </table>
                </div>

                <!-- 紋理列表 -->
                <div v-else class="detail-table-wrap">
                    <table class="detail-table">
                        <thead>
                            <tr>
                                <th>紋理識別碼</th>
                                <th>尺寸</th>
                                <th>每幀 / 每秒 ⬇</th>
                                <th>最近使用</th>
                                <th>操作</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr v-for="(texture, idx) in sortedTextures" :key="idx">
                                <td class="texture-id" :title="texture.id">{{ texture.id }}</td>
                                <td class="size-text">{{ texture.size || '-' }}</td>
                                <td>
                                    <div class="count-bar">
                                        <div class="count-fill" :style="{ width: Math.min(((texture.perSec || 0) / maxTexturePerSec) * 100, 100) + '%' }"></div>
                                        <span class="count-text">{{ texture.perFrame || 0 }} / {{ (texture.perSec || 0).toLocaleString() }}</span>
                                    </div>
                                </td>
                                <td class="time-text">{{ formatTime(texture.lastUsed) }}</td>
                                <td>
                                    <button v-if="texture.assetUuid" class="locate-btn" @click="locateAsset(texture)"
                                        :title="'在資源管理員中定位: ' + texture.assetName">🎯 定位</button>
                                    <span v-else class="no-asset">-</span>
                                </td>
                            </tr>
                            <tr v-if="sortedTextures.length === 0">
                                <td colspan="5" class="empty-row">暫無資料</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- 最佳化建議 -->
            <div class="detail-hints">
                <div class="hint-title">💡 最佳化建議</div>
                <ul class="hint-list">
                    <li>著色器切換過多：檢查材質排序，合併相似材質，減少狀態切換</li>
                    <li>紋理綁定過多：使用圖集(Texture Atlas)，合併小紋理，減少紋理切換</li>
                    <li>批次最佳化：相同材質/紋理的節點盡量連續渲染</li>
                    <li>點擊 🎯 定位按鈕可跳轉到資源管理員檢視具體資源</li>
                </ul>
            </div>
        </div>
    `
});

const { ref, computed, nextTick } = require('vue');

// @ts-ignore
export const NodeTree = {
    props: {
        treeData: {
            type: Object,
            default: () => ({ children: [] })
        }
    },
    emits: ['select', 'hover'],
    template: `
        <div class="node-tree-wrap" @click="onContainerClick">
            <div class="search-bar" style="position: relative;">
                <input type="text" v-model="searchQuery" placeholder="🔍 搜尋節點名稱..." style="padding-right: 24px;" />
                <span v-if="searchQuery" @click="clearSearch" title="清空搜尋與定位"
                      style="position: absolute; right: 10px; top: 46%; transform: translateY(-50%); cursor: pointer; color: #888; font-size: 16px; font-weight: bold;">
                    &times;
                </span>
            </div>
            <div class="tree-content" ref="treeContentRef" style="padding-bottom: 0;">
                <div style="min-width: 100%; width: max-content; padding-bottom: 5px;">
                    <div v-if="visibleNodes.length === 0" class="empty-hint">
                        沒有找到符合的節點
                    </div>
                    <div v-for="node in visibleNodes" :key="node.id" 
                         class="tree-node" 
                         :class="[
                            { 
                                active: node.id === selectedId, 
                                inactive: !node.activeInHierarchy 
                            },
                            getPrefabClass(node)
                         ]"
                         :style="{ paddingLeft: (node.depth * 15 + 5) + 'px' }"
                         @click="selectNode(node)"
                         @mouseenter="hoverNode(node)"
                         @mouseleave="clearHover()">
                         
                        <span class="caret" 
                              :class="{ expanded: node.expanded, hidden: !node.hasChildren }"
                              @click.stop="toggleExpand(node)">▶</span>
                              
                        <span class="node-icon" v-if="getIcon(node)">{{ getIcon(node) }}</span>
                        <span class="node-name" v-html="highlight(node.name, node.isMatch)"></span>
                        
                        <span v-if="node.matchedComponent" style="margin-left: auto; font-size: 11px; color: #888; display: inline-block;">
                            ({{ node.matchedComponent }})
                        </span>
                        
                        <span v-if="node.componentsCount > 0" class="comp-badge" :style="node.matchedComponent ? 'margin-left: 5px;' : ''">
                            {{ node.componentsCount }} 📄
                        </span>
                    </div>
                </div>
            </div>
        </div>
    `,
    setup(props: any, { emit }: any) {
        const searchQuery = ref('');
        const selectedId = ref('');
        // 捲動定位容器：面板執行於 Shadow DOM，必須從元件內部容器查詢目標行
        const treeContentRef = ref(null);
        // 儲存節點的展開狀態 id -> boolean
        const expandedState = ref({} as Record<string, boolean>);

        // 打平層級樹結構為一維陣列，便於執行虛擬列表渲染和搜尋過濾
        const visibleNodes = computed(() => {
            const list: any[] = [];
            const queries = searchQuery.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
            const isSearching = queries.length > 0;
            
            // 第一遍：深搜打上符合標記快取
            const matchState = new Map<string, { isMatch: boolean, hasMatchedDescendant: boolean, matchedComponent: string }>();
            
            function markMatches(node: any): { isMatch: boolean, hasMatchedDescendant: boolean, matchedComponent: string } {
                if (!node || !node.id) return { isMatch: false, hasMatchedDescendant: false, matchedComponent: '' };
                
                let isMatch = true;
                let matchedComponent = '';
                
                if (isSearching) {
                    const nodeNameLower = (node.name || '').toLowerCase();
                    const cList = node.componentNames || (Array.isArray(node.components) ? node.components : []);
                    const cNamesLower = cList.map((c: string) => c.toLowerCase());
                    isMatch = queries.every((q: string) => {
                        if (nodeNameLower.includes(q)) return true;
                        const matchIdx = cNamesLower.findIndex((c: string) => c.includes(q));
                        if (matchIdx !== -1) {
                            if (!matchedComponent) matchedComponent = cList[matchIdx];
                            return true;
                        }
                        return false;
                    });
                } else {
                    isMatch = false;
                }
                
                let hasMatchedDescendant = false;
                if (node.children && node.children.length > 0) {
                    for (const child of node.children) {
                        const childRes = markMatches(child);
                        if (childRes.isMatch || childRes.hasMatchedDescendant) {
                            hasMatchedDescendant = true;
                        }
                    }
                }
                
                const state = { isMatch, hasMatchedDescendant, matchedComponent };
                matchState.set(node.id, state);
                return state;
            }

            if (isSearching) {
                if (props.treeData && props.treeData.id) {
                    markMatches(props.treeData);
                } else if (props.treeData && props.treeData.children) {
                    for (const child of props.treeData.children) {
                        markMatches(child);
                    }
                }
            }

            // 第二遍：入隊可見渲染列表
            function traverse(node: any, depth: number, isVisible: boolean, isRevealedByParent: boolean, currentPath: string[]) {
                if (!node || !node.id) return;
                
                const hasChildren = node.children && node.children.length > 0;
                
                if (expandedState.value[node.id] === undefined) {
                    expandedState.value[node.id] = depth < 1;
                }

                let matches = false;
                let matchedComponent = '';
                let hasMatchedDescendant = false;
                
                if (isSearching) {
                    const state = matchState.get(node.id);
                    if (state) {
                        matches = state.isMatch;
                        matchedComponent = state.matchedComponent;
                        hasMatchedDescendant = state.hasMatchedDescendant;
                    }
                }

                let shouldPush = false;
                if (!isSearching) {
                    shouldPush = isVisible;
                } else {
                    shouldPush = isVisible && (matches || hasMatchedDescendant); // 嚴格路徑過濾，只塞入符合鏈
                }

                if (shouldPush) {
                    list.push({
                        id: node.id,
                        name: node.name,
                        active: node.active,
                        activeInHierarchy: node.activeInHierarchy,
                        isScene: node.isScene,
                        isPrefab: node.isPrefab,
                        prefabRoot: node.prefabRoot,
                        prefabDepth: node.prefabDepth,
                        depth,
                        expanded: isSearching && hasMatchedDescendant ? true : !!expandedState.value[node.id],
                        hasChildren,
                        componentsCount: typeof node.components === 'number' ? node.components : (Array.isArray(node.components) ? node.components.length : 0),
                        matchedComponent,
                        isMatch: isSearching ? matches : undefined,
                        ancestorIds: currentPath
                    });
                }

                if (hasChildren) {
                    const nextPath = [...currentPath, node.id];
                    for (const child of node.children) {
                        let childVisible = false;
                        let childRevealedByParent = false;
                        
                        if (!isSearching) {
                            childVisible = isVisible && !!expandedState.value[node.id];
                        } else {
                            const childState = matchState.get(child.id);
                            const childOnTrack = childState ? (childState.isMatch || childState.hasMatchedDescendant) : false;
                            
                            if (childOnTrack) {
                                childVisible = isVisible; // 只有位於符合樹幹上的子節點才有資格向下鑽遞可見性
                            } else {
                                childVisible = false; // 嚴格剔除一切不相關的並列節點以及普通子節點
                            }
                        }
                        
                        traverse(child, depth + 1, childVisible, false, nextPath);
                    }
                }
            }

            if (props.treeData && props.treeData.id) {
                traverse(props.treeData, 0, true, false, []);
            } else if (props.treeData && props.treeData.children) {
                for (const child of props.treeData.children) {
                    traverse(child, 0, true, false, []);
                }
            }
            
            return list;
        });

        const toggleExpand = (node: any) => {
            if (!node.hasChildren) return;
            expandedState.value[node.id] = !expandedState.value[node.id];
        };

        const selectNode = (node: any) => {
            // 切換取消選取：再次點擊已選取節點則清除選取
            if (node.id === selectedId.value) {
                console.log(`[Selection-Debug] Trigger: Panel-Tree-ToggleDeselect | NodeID: ${node.id}`);
                selectedId.value = '';
                emit('select', null);
                return;
            }
            console.log(`[Selection-Debug] Trigger: Panel-Tree-Click | NodeID: ${node.id} | Name: ${node.name || 'Unknown'}`);
            selectedId.value = node.id;
            // 記錄下所有的祖先級 ID 以便清除搜尋後能自動連級展開
            if (node.ancestorIds) {
                node.ancestorIds.forEach((pid: string) => {
                    expandedState.value[pid] = true;
                });
            }
            emit('select', node);
        };

        const hoverNode = (node: any) => {
            emit('hover', node);
        };

        const clearHover = () => {
            emit('hover', null);
        };

        const expandToNode = (targetId: string) => {
            let path: string[] | null = null;
            function findPath(node: any, currentPath: string[]): boolean {
                if (!node) return false;
                if (node.id === targetId) {
                    path = currentPath;
                    return true;
                }
                const nextPath = [...currentPath, node.id];
                if (node.children) {
                    for (const child of node.children) {
                        if (findPath(child, nextPath)) return true;
                    }
                }
                return false;
            }

            let found = false;
            if (props.treeData && props.treeData.id) {
                found = findPath(props.treeData, []);
            } else if (props.treeData && props.treeData.children) {
                for (const child of props.treeData.children) {
                    if (findPath(child, [])) {
                        found = true;
                        break;
                    }
                }
            }

            if (found && path) {
                // 1. 展開所有長輩節點
                (path as string[]).forEach((pid: string) => {
                    expandedState.value[pid] = true;
                });
                
                // 2. 模擬高亮選取物件
                selectedId.value = targetId;

                // 3. 若搜尋過濾把目標行藏住了，先清空搜尋關鍵字讓目標行渲染可見
                if (searchQuery.value) {
                    searchQuery.value = '';
                }

                // 4. 等展開/選取/清搜尋渲染完成後，從元件內容器查詢目標行並滑向視野中央
                // 注意：面板執行在 Shadow DOM 中，document.querySelector 穿不透 Shadow 邊界，必須使用元件內容器查詢
                nextTick(() => {
                    const container: any = treeContentRef.value;
                    const el = container ? container.querySelector('.tree-node.active') : null;
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                });

                console.log(`[Selection-Debug] Trigger: Panel-Tree-ExpandToNode | TargetID: ${targetId}`);

                // 發送給外層通知資料裝配
                emit('select', { id: targetId });
                return true;
            }
            return false;
        };

        const clearSearch = () => {
            searchQuery.value = '';
        };

        const onContainerClick = (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            if (target.closest('.search-bar') || target.closest('.tree-node')) {
                return;
            }
            if (selectedId.value !== '') {
                selectedId.value = '';
                emit('select', null);
            }
        };

        const highlight = (name: string, isMatch?: boolean) => {
            if (isMatch === false) return name; // 搜尋模式下此節點並不符合
            const queries = searchQuery.value.trim().split(/\s+/).filter(Boolean);
            if (queries.length === 0) return name;
            
            const escapedQueries = queries.map((q: string) => q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
            const regex = new RegExp('(' + escapedQueries.join('|') + ')', 'gi');
            return name.replace(regex, '<mark>$1</mark>');
        };

        const getIcon = (node: any) => {
            if (node.isScene) return '🌐';
            if (node.prefabRoot) return '📦';
            return ''; // 普通節點沒有任何圖示，避免任何像核取方塊的錯覺
        };

        const getPrefabClass = (node: any) => {
            if (!node.isPrefab) return '';
            const depth = Math.min(node.prefabDepth, 3);
            return `prefab-depth-${depth}`;
        };

        return {
            searchQuery,
            selectedId,
            treeContentRef,
            visibleNodes,
            toggleExpand,
            selectNode,
            clearSearch,
            highlight,
            getIcon,
            getPrefabClass,
            expandToNode,
            hoverNode,
            clearHover,
            onContainerClick
        };
    }
};

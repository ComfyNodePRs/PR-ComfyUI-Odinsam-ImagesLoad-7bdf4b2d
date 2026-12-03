/**
 * 多图加载：缩放显隐对齐图像加载，底部是图库。
 * 默认「不缩放」只留缩放方式；换方式后再露出对应参数。
 */

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE = "ImagesLoad";
const MODE_NONE = "不缩放";
const MODE_TOTAL = "按总像素";
const MODE_MATCH = "匹配另一张图";
const MIN_GALLERY = 180;
const PAD = 18;

/** 每种缩放方式要露出的控件。不缩放时一项都不留。缩放算法只在真正缩放时出现。 */
const MODE_WIDGETS = {
    [MODE_NONE]: [],
    [MODE_TOTAL]: ["scale_method", "megapixels", "resolution_steps"],
    指定宽高: ["scale_method", "width", "height", "crop"],
    按倍数: ["scale_method", "multiplier"],
    最长边: ["scale_method", "longer_size"],
    最短边: ["scale_method", "shorter_size"],
    只改宽度: ["scale_method", "width"],
    只改高度: ["scale_method", "height"],
    [MODE_MATCH]: ["scale_method", "crop"],
    对齐到倍数: ["scale_method", "multiple"],
};

const CONTROLLED_WIDGETS = [
    "scale_method",
    "megapixels",
    "resolution_steps",
    "multiplier",
    "width",
    "height",
    "longer_size",
    "shorter_size",
    "multiple",
    "crop",
];

const MATCH_INPUTS = [
    { name: "match", type: "IMAGE" },
    { name: "match_mask", type: "MASK" },
];

const DEFAULTS = {
    scale_mode: MODE_NONE,
    scale_method: "兰索斯",
    megapixels: 1,
    resolution_steps: 1,
    multiplier: 1,
    width: 512,
    height: 512,
    longer_size: 512,
    shorter_size: 512,
    multiple: 8,
    crop: "不裁切",
};

/** 界面读 label，不读内部名。 */
const LABELS = {
    scale_mode: "缩放方式",
    scale_method: "缩放算法",
    megapixels: "像素数量",
    resolution_steps: "分辨率步数",
    multiplier: "倍数",
    width: "宽度",
    height: "高度",
    longer_size: "最长边",
    shorter_size: "最短边",
    multiple: "倍数对齐",
    crop: "裁切",
    image_paths: "图像路径",
    gallery: "图库",
    match: "匹配图像",
    match_mask: "匹配遮罩",
    图像列表: "图像列表",
};

/**
 * @param {object} node
 */
function applyLabels(node) {
    for (const widget of node.widgets || []) {
        const text = LABELS[widget?.name];
        if (!text) continue;
        widget.label = text;
        widget.displayLabel = text;
    }
    for (const input of node.inputs || []) {
        const text = LABELS[input?.name];
        if (!text) continue;
        input.label = text;
        input.displayLabel = text;
    }
    for (const output of node.outputs || []) {
        const text = LABELS[output?.name];
        if (!text) continue;
        output.label = text;
        output.displayLabel = text;
    }
}

const STYLES = `
.odinsam-mil-container {
    width: 100%;
    height: 100%;
    min-height: ${MIN_GALLERY}px;
    box-sizing: border-box;
    align-self: stretch;
    background: var(--bg-color, #1a1a1a);
    border: 1px solid var(--border-color, #333);
    border-radius: 6px;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    pointer-events: auto;
    overflow: hidden;
}
.odinsam-mil-toolbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; width: 100%; }
.odinsam-mil-btn {
    padding: 4px 10px; border-radius: 4px; border: 1px solid #555; cursor: pointer;
    font-size: 12px; font-family: inherit; white-space: nowrap;
}
.odinsam-mil-btn-primary { background: #3a6fd8; color: #fff; border-color: #2a5fc8; }
.odinsam-mil-btn-danger { background: #c0392b; color: #fff; border-color: #a93226; }
.odinsam-mil-btn-normal { background: #2a2a2a; color: #ccc; }
.odinsam-mil-count { margin-left: auto; font-size: 11px; color: #888; }
.odinsam-mil-grid-wrapper { flex: 1 1 auto; min-height: 0; width: 100%; align-self: stretch; overflow: hidden; }
.odinsam-mil-grid {
    height: 100%;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
    grid-auto-rows: 88px;
    gap: 6px;
    overflow: auto;
    align-content: start;
}
.odinsam-mil-thumb {
    position: relative; border-radius: 4px; overflow: hidden; background: #111;
    border: 2px solid transparent; cursor: grab; min-width: 0; min-height: 0;
}
.odinsam-mil-thumb:hover { border-color: #3a6fd8; }
.odinsam-mil-thumb-pic {
    width: 100%; height: 100%;
    background-size: contain; background-repeat: no-repeat; background-position: center;
    pointer-events: none;
}
.odinsam-mil-badge, .odinsam-mil-name {
    position: absolute; left: 0; right: 0; padding: 1px 4px;
    font-size: 9px; color: #eee; pointer-events: none;
    background: linear-gradient(to bottom, rgba(0,0,0,.6), transparent);
}
.odinsam-mil-badge { top: 0; display: flex; justify-content: space-between; }
.odinsam-mil-name {
    bottom: 0; top: auto;
    background: linear-gradient(to top, rgba(0,0,0,.65), transparent);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: center;
}
.odinsam-mil-delete {
    position: absolute; top: 2px; right: 2px; width: 16px; height: 16px;
    border: none; border-radius: 50%; background: rgba(200,0,0,.8); color: #fff;
    cursor: pointer; display: none; z-index: 2; padding: 0; line-height: 16px;
}
.odinsam-mil-thumb:hover .odinsam-mil-delete { display: block; }
.odinsam-mil-placeholder {
    grid-column: 1 / -1; min-height: 72px; display: flex; align-items: center; justify-content: center;
    color: #777; font-size: 12px; text-align: center; padding: 12px;
}
`;

let styleInjected = false;

function injectStyles() {
    if (styleInjected) return;
    const style = document.createElement("style");
    style.textContent = STYLES;
    document.head.appendChild(style);
    styleInjected = true;
}

function isOurNode(node) {
    return (node?.comfyClass || node?.type) === NODE;
}

/**
 * @param {object} widget
 * @param {boolean} shown
 */
function setWidgetShown(widget, shown) {
    if (!widget) return;
    if (!widget.__milOrigin) {
        widget.__milOrigin = {
            type: widget.type,
            computeSize: widget.computeSize,
            hasComputeSize: Object.prototype.hasOwnProperty.call(widget, "computeSize"),
        };
    }
    widget.options = widget.options || {};
    if (shown) {
        const origin = widget.__milOrigin;
        if (origin.type && String(widget.type || "").toLowerCase().includes("hidden")) {
            widget.type = origin.type;
        }
        widget.hidden = false;
        widget.options.hidden = false;
        if (origin.hasComputeSize) widget.computeSize = origin.computeSize;
        else {
            try {
                delete widget.computeSize;
            } catch (_) {
                widget.computeSize = undefined;
            }
        }
        return;
    }
    widget.hidden = true;
    widget.options.hidden = true;
    widget.computeSize = () => [0, -4];
}

function hidePaths(node) {
    const widget = (node.widgets || []).find((item) => item?.name === "image_paths");
    setWidgetShown(widget, false);
}

/**
 * @param {object} node
 * @param {boolean} shown
 */
function syncMatchInputs(node, shown) {
    const inputs = node.inputs || [];
    for (const spec of MATCH_INPUTS) {
        const index = inputs.findIndex((inp) => inp?.name === spec.name);
        if (shown) {
            if (index >= 0) continue;
            node.addInput?.(spec.name, spec.type);
            continue;
        }
        if (index < 0) continue;
        try {
            if (inputs[index]?.link != null) node.disconnectInput?.(index);
        } catch (_) {
            /* 没有连线时忽略 */
        }
        node.removeInput?.(index);
    }
}

function applyScaleVisibility(node) {
    if (!isOurNode(node)) return;
    const modeWidget = (node.widgets || []).find((widget) => widget?.name === "scale_mode");
    const mode = modeWidget?.value || MODE_NONE;
    const shown = new Set(MODE_WIDGETS[mode] || []);
    for (const name of CONTROLLED_WIDGETS) {
        const widget = (node.widgets || []).find((item) => item?.name === name);
        setWidgetShown(widget, shown.has(name));
    }
    syncMatchInputs(node, mode === MODE_MATCH);
    hidePaths(node);
    applyLabels(node);
    node.fitImagesLoadGallery?.();
    node.setDirtyCanvas?.(true, true);
}

function bindScaleMode(node) {
    const modeWidget = (node.widgets || []).find((widget) => widget?.name === "scale_mode");
    if (!modeWidget || modeWidget.__milScaleBound) return;
    modeWidget.__milScaleBound = true;
    const previous = modeWidget.callback;
    modeWidget.callback = function () {
        const result = previous?.apply(this, arguments);
        applyScaleVisibility(node);
        return result;
    };
}

function findWidget(node, name) {
    return (node.widgets || []).find((widget) => widget?.name === name);
}

function parsePaths(node) {
    const widget = findWidget(node, "image_paths");
    return String(widget?.value || "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
}

function writePaths(node, paths) {
    const widget = findWidget(node, "image_paths");
    if (!widget) return;
    widget.value = paths.join("\n");
}

function thumbUrl(path) {
    return "/odinsam_images_load/thumbnail?path=" + encodeURIComponent(path);
}

function ensureGallery(node) {
    if (!isOurNode(node) || node.__milGallery) return;
    injectStyles();
    node.__milGallery = true;

    const container = document.createElement("div");
    container.className = "odinsam-mil-container";
    const toolbar = document.createElement("div");
    toolbar.className = "odinsam-mil-toolbar";
    const gridWrapper = document.createElement("div");
    gridWrapper.className = "odinsam-mil-grid-wrapper";
    const grid = document.createElement("div");
    grid.className = "odinsam-mil-grid";
    gridWrapper.appendChild(grid);
    container.append(toolbar, gridWrapper);

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.multiple = true;
    fileInput.accept = "image/*";
    fileInput.style.display = "none";
    container.appendChild(fileInput);

    const galleryWidget = node.addDOMWidget("gallery", "html_gallery", container, {
        serialize: false,
    });

    let items = [];
    let generation = 0;

    function render() {
        grid.innerHTML = "";
        const count = toolbar.querySelector(".odinsam-mil-count");
        if (count) count.textContent = items.length ? `${items.length} 张` : "";
        if (!items.length) {
            const placeholder = document.createElement("div");
            placeholder.className = "odinsam-mil-placeholder";
            placeholder.textContent = "点击「载入图像」添加图片，或拖拽/粘贴";
            grid.appendChild(placeholder);
            return;
        }
        items.forEach((item, index) => {
            const wrap = document.createElement("div");
            wrap.className = "odinsam-mil-thumb";
            wrap.draggable = true;
            wrap.dataset.index = String(index);

            const pic = document.createElement("div");
            pic.className = "odinsam-mil-thumb-pic";
            pic.style.backgroundImage = `url("${thumbUrl(item.path)}")`;
            wrap.appendChild(pic);

            const badge = document.createElement("div");
            badge.className = "odinsam-mil-badge";
            const indexLabel = document.createElement("span");
            indexLabel.textContent = `#${index + 1}`;
            const sizeLabel = document.createElement("span");
            sizeLabel.textContent = item.w && item.h ? `${item.w}×${item.h}` : "";
            badge.append(indexLabel, sizeLabel);

            const name = document.createElement("div");
            name.className = "odinsam-mil-name";
            name.textContent = item.name;

            const del = document.createElement("button");
            del.className = "odinsam-mil-delete";
            del.textContent = "×";
            del.onclick = (event) => {
                event.preventDefault();
                event.stopPropagation();
                removeAt(index);
            };

            wrap.ondragstart = (event) => {
                event.dataTransfer?.setData("text/plain", String(index));
            };
            wrap.ondragover = (event) => {
                event.preventDefault();
                if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
            };
            wrap.ondrop = (event) => {
                const files = Array.from(event.dataTransfer?.files || []).filter((file) =>
                    file.type.startsWith("image/")
                );
                if (files.length) return;
                event.preventDefault();
                event.stopPropagation();
                const from = Number.parseInt(event.dataTransfer?.getData("text/plain") || "", 10);
                const to = Number.parseInt(wrap.dataset.index || "", 10);
                if (Number.isNaN(from) || Number.isNaN(to) || from === to) return;
                const paths = parsePaths(node);
                const [moved] = paths.splice(from, 1);
                if (moved == null) return;
                paths.splice(to, 0, moved);
                writePaths(node, paths);
                refresh();
            };

            wrap.append(badge, name, del);
            grid.appendChild(wrap);
        });
    }

    async function loadInfo(gen) {
        await Promise.all(
            items.map(async (item) => {
                try {
                    const resp = await api.fetchApi("/odinsam_images_load/info", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ path: item.path }),
                    });
                    if (!resp.ok) return;
                    const data = await resp.json();
                    if (data.width && data.height) {
                        item.w = data.width;
                        item.h = data.height;
                    }
                } catch (_) {
                    /* 分辨率标签缺失时仍显示缩略图 */
                }
            })
        );
        if (gen !== generation) return;
        render();
    }

    function refresh() {
        const gen = ++generation;
        items = parsePaths(node).map((path) => ({
            path,
            name: path.replace(/\\/g, "/").split("/").pop() || path,
            w: 0,
            h: 0,
        }));
        render();
        loadInfo(gen);
        node.setDirtyCanvas?.(true, true);
    }

    function removeAt(index) {
        const paths = parsePaths(node);
        paths.splice(index, 1);
        writePaths(node, paths);
        refresh();
    }

    async function handleFiles(files) {
        const list = Array.from(files || []).filter((file) => file.type.startsWith("image/"));
        if (!list.length) return;
        const uploaded = [];
        for (const file of list) {
            const body = new FormData();
            body.append("image", file);
            try {
                const resp = await api.fetchApi("/upload/image", { method: "POST", body });
                if (!resp.ok) continue;
                const data = await resp.json();
                let name = data.name || "";
                if (data.subfolder) name = `${data.subfolder}/${name}`;
                if (name) uploaded.push(name);
            } catch (err) {
                console.warn("[多图加载] 上传失败", err);
            }
        }
        if (!uploaded.length) return;
        const current = parsePaths(node);
        const seen = new Set(current.map((path) => path.replace(/\\/g, "/").toLowerCase()));
        for (const path of uploaded) {
            const key = path.replace(/\\/g, "/").toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            current.push(path);
        }
        writePaths(node, current);
        refresh();
    }

    function button(text, className) {
        const el = document.createElement("button");
        el.type = "button";
        el.textContent = text;
        el.className = `odinsam-mil-btn ${className}`;
        return el;
    }

    const upload = button("载入图像", "odinsam-mil-btn-primary");
    const resort = button("重新排序", "odinsam-mil-btn-normal");
    const clear = button("清空图像", "odinsam-mil-btn-danger");
    const reset = button("恢复默认", "odinsam-mil-btn-normal");
    const count = document.createElement("span");
    count.className = "odinsam-mil-count";
    toolbar.append(upload, resort, clear, reset, count);

    upload.onclick = () => fileInput.click();
    fileInput.onchange = () => {
        handleFiles(fileInput.files);
        fileInput.value = "";
    };
    resort.onclick = () => {
        const paths = parsePaths(node);
        paths.sort((a, b) => {
            const left = a.replace(/\\/g, "/").split("/").pop() || a;
            const right = b.replace(/\\/g, "/").split("/").pop() || b;
            return left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
        });
        writePaths(node, paths);
        refresh();
    };
    clear.onclick = () => {
        writePaths(node, []);
        refresh();
    };
    reset.onclick = () => {
        for (const widget of node.widgets || []) {
            if (!Object.prototype.hasOwnProperty.call(DEFAULTS, widget.name)) continue;
            widget.value = DEFAULTS[widget.name];
            if (widget.inputEl) widget.inputEl.value = widget.value;
            widget.callback?.(widget.value);
        }
        applyScaleVisibility(node);
    };

    container.addEventListener("dragover", (event) => {
        event.preventDefault();
        event.stopPropagation();
    });
    container.addEventListener("drop", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const files = Array.from(event.dataTransfer?.files || []).filter((file) =>
            file.type.startsWith("image/")
        );
        if (files.length) handleFiles(files);
    });
    container.addEventListener(
        "wheel",
        (event) => {
            const canvas = app.canvas;
            const handler = canvas?.onMouseWheel || canvas?.processMouseWheel;
            if (typeof handler === "function") {
                event.preventDefault();
                handler.call(canvas, event);
            }
        },
        { passive: false }
    );

    const onPaste = (event) => {
        const selected = app.canvas?.selected_nodes;
        const hit =
            selected &&
            (typeof selected.has === "function" ? selected.has(node.id) : selected[node.id] != null);
        if (!hit) return;
        const files = [];
        for (const item of event.clipboardData?.items || []) {
            if (item.kind === "file" && item.type.startsWith("image/")) {
                const file = item.getAsFile();
                if (file) files.push(file);
            }
        }
        if (!files.length) return;
        event.preventDefault();
        handleFiles(files);
    };
    document.addEventListener("paste", onPaste);
    const previousRemoved = node.onRemoved;
    node.onRemoved = function () {
        document.removeEventListener("paste", onPaste);
        previousRemoved?.apply(this, arguments);
    };

    node.fitImagesLoadGallery = function () {
        if (this.__milFitting) return;
        this.__milFitting = true;
        try {
            const y = galleryWidget.last_y || 0;
            const width = Math.max(340, this.size?.[0] || 380);
            const minH = Math.max(420, y + MIN_GALLERY + PAD);
            this.min_size = [340, minH];
            if (!this.size || this.size[1] < minH - 2) {
                this.setSize?.([width, minH]);
            }
            const avail = Math.max(MIN_GALLERY, (this.size?.[1] || minH) - (galleryWidget.last_y || y) - PAD);
            container.style.height = `${avail}px`;
            container.style.width = "100%";
        } finally {
            this.__milFitting = false;
        }
    };

    const previousResize = node.onResize;
    node.onResize = function (size) {
        previousResize?.apply(this, arguments);
        this.fitImagesLoadGallery?.();
        return size;
    };

    refresh();
    node.fitImagesLoadGallery?.();
}

function setupNode(node) {
    if (!isOurNode(node)) return;
    hidePaths(node);
    bindScaleMode(node);
    ensureGallery(node);
    applyScaleVisibility(node);
}

app.registerExtension({
    name: "OdinSam.ImagesLoad",

    async nodeCreated(node) {
        setupNode(node);
        if (!isOurNode(node) || node.__milRetry) return;
        node.__milRetry = true;
        for (const delay of [0, 80, 300, 800, 1600]) {
            setTimeout(() => {
                try {
                    setupNode(node);
                } catch (err) {
                    console.warn("[多图加载] 初始化失败", err);
                }
            }, delay);
        }
    },

    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData?.name !== NODE) return;
        const previous = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const result = previous?.apply(this, arguments);
            setupNode(this);
            return result;
        };
    },
});

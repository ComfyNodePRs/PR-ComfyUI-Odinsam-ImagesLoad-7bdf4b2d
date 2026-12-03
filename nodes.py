"""多图加载：图库载入多张图，按图像加载同一套缩放方式处理，输出图像列表。"""

from __future__ import annotations

import os

import folder_paths
import node_helpers
import nodes
import numpy as np
import torch
from PIL import Image, ImageFile, ImageOps

from .kit_bridge import embed_kit_config
from .scaling import (
    CROP_DISABLED,
    CROP_OPTIONS,
    MODE_DIMENSIONS,
    MODE_HEIGHT,
    MODE_LONGER,
    MODE_MATCH,
    MODE_MULTIPLE,
    MODE_MULTIPLIER,
    MODE_NONE,
    MODE_SHORTER,
    MODE_TOTAL_PIXELS,
    MODE_WIDTH,
    METHOD_LANCZOS,
    SCALE_METHODS,
    SCALE_MODES,
    apply_scale,
)

_MAX_RESOLUTION = nodes.MAX_RESOLUTION

_KIT_CONFIG = {
    "version": 1,
    "labels": {
        "scale_mode": "缩放方式",
        "scale_method": "缩放算法",
        "megapixels": "像素数量",
        "resolution_steps": "分辨率步数",
        "multiplier": "倍数",
        "width": "宽度",
        "height": "高度",
        "longer_size": "最长边",
        "shorter_size": "最短边",
        "multiple": "倍数对齐",
        "crop": "裁切",
        "match": "匹配图像",
        "match_mask": "匹配遮罩",
        "gallery": "图库",
        "image_paths": "图像路径",
        "图像列表": "图像列表",
    },
    "sections": [],
    "visibility": [
        {
            "watch": "scale_mode",
            "equals": [MODE_TOTAL_PIXELS],
            "showWidgets": ["scale_method", "megapixels", "resolution_steps"],
        },
        {
            "watch": "scale_mode",
            "equals": [MODE_DIMENSIONS],
            "showWidgets": ["scale_method", "width", "height", "crop"],
        },
        {
            "watch": "scale_mode",
            "equals": [MODE_MULTIPLIER],
            "showWidgets": ["scale_method", "multiplier"],
        },
        {
            "watch": "scale_mode",
            "equals": [MODE_LONGER],
            "showWidgets": ["scale_method", "longer_size"],
        },
        {
            "watch": "scale_mode",
            "equals": [MODE_SHORTER],
            "showWidgets": ["scale_method", "shorter_size"],
        },
        {
            "watch": "scale_mode",
            "equals": [MODE_WIDTH],
            "showWidgets": ["scale_method", "width"],
        },
        {
            "watch": "scale_mode",
            "equals": [MODE_HEIGHT],
            "showWidgets": ["scale_method", "height"],
        },
        {
            "watch": "scale_mode",
            "equals": [MODE_MATCH],
            "showWidgets": ["scale_method", "crop"],
            "showInputs": ["match", "match_mask"],
        },
        {
            "watch": "scale_mode",
            "equals": [MODE_MULTIPLE],
            "showWidgets": ["scale_method", "multiple"],
        },
    ],
    # 图库高度由前端撑开。free 让 KIT 不把节点收回成参数行那么矮。
    "size": {"height": "free"},
    "grow": {"widgets": ["gallery"], "minHeight": 180},
}


def _allowed_roots() -> list[str]:
    roots = [folder_paths.get_input_directory(), folder_paths.get_output_directory()]
    return [os.path.normcase(os.path.realpath(root)) for root in roots if root]


def _inside(path: str, roots: list[str]) -> bool:
    real = os.path.normcase(os.path.realpath(path))
    return any(real == root or real.startswith(root + os.sep) for root in roots)


def _path_lines(image_paths: str) -> list[str]:
    return [line.strip() for line in str(image_paths or "").splitlines() if line.strip()]


def resolve_image_file(token: str) -> str | None:
    """把图库里的一行解析成 input/output 目录内的真实文件。目录外的路径一律拒绝。"""
    text = str(token or "").strip()
    if text.endswith("[input]"):
        text = text[: -len("[input]")].strip()
    elif text.endswith("[output]"):
        text = text[: -len("[output]")].strip()
    if not text:
        return None

    input_dir = folder_paths.get_input_directory()
    output_dir = folder_paths.get_output_directory()
    candidates = []
    if os.path.isabs(text):
        candidates.append(text)
    else:
        candidates.append(os.path.join(input_dir, text))
        if output_dir:
            candidates.append(os.path.join(output_dir, text))
    base = os.path.basename(text)
    if base and base != text:
        candidates.append(os.path.join(input_dir, base))
        if output_dir:
            candidates.append(os.path.join(output_dir, base))

    roots = _allowed_roots()
    for candidate in candidates:
        if not os.path.isfile(candidate):
            continue
        if _inside(candidate, roots):
            return os.path.realpath(candidate)
    return None


def _open_image(path: str):
    try:
        return node_helpers.pillow(Image.open, path)
    except Exception:
        prev = ImageFile.LOAD_TRUNCATED_IMAGES
        ImageFile.LOAD_TRUNCATED_IMAGES = True
        try:
            return Image.open(path)
        finally:
            ImageFile.LOAD_TRUNCATED_IMAGES = prev


def load_tensor(path: str):
    """与官方 LoadImage 一致：EXIF 方向修正后转 RGB，得到 (1,H,W,3)。"""
    input_dir = os.path.realpath(folder_paths.get_input_directory())
    real = os.path.realpath(path)
    if _inside(real, [os.path.normcase(input_dir)]):
        rel = os.path.relpath(real, input_dir).replace("\\", "/")
        try:
            image, _mask = nodes.LoadImage().load_image(rel)
            return image
        except Exception:
            pass

    img = _open_image(real)
    img = ImageOps.exif_transpose(img)
    if img.mode == "I":
        img = img.point(lambda i: i * (1 / 255))
    img = img.convert("RGB")
    array = np.array(img).astype(np.float32) / 255.0
    return torch.from_numpy(array).unsqueeze(0)


def _file_stamp(path: str) -> str:
    stat = os.stat(path)
    return f"{path}:{stat.st_mtime_ns}:{stat.st_size}"


class ImagesLoad:
    """从节点图库加载多张图。每张按当前缩放方式独立处理，汇总为图像列表。"""

    CATEGORY = "OdinSam/ImagesLoad"
    SEARCH_ALIASES = ["odinsam", "images load", "multi image", "多图加载", "图像列表"]
    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("图像列表",)
    OUTPUT_IS_LIST = (True,)
    FUNCTION = "load_images"
    DESCRIPTION = embed_kit_config(
        "OdinSam 多图加载：在节点里载入多张图，按与「图像加载」相同的缩放方式逐张处理，输出图像列表。"
        "默认不缩放，原图直接输出。选了缩放方式后，只显示该方式要用的参数。"
        "没有上游图像口，也没有批次/列表切换。下游接到图像列表口时按张展开。"
        "可选安装 OdinSamKit（最低>=0.2.60）获得中文标签和缩放参数显隐。"
        "图库控件声明为 grow，节点高度为 free：拉高节点时变高的是底部图库。",
        _KIT_CONFIG,
    )

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "scale_mode": (SCALE_MODES, {"default": MODE_NONE}),
                "scale_method": (SCALE_METHODS, {"default": METHOD_LANCZOS}),
                "megapixels": (
                    "FLOAT",
                    {"default": 1.0, "min": 0.01, "max": 16.0, "step": 0.01},
                ),
                "resolution_steps": ("INT", {"default": 1, "min": 1, "max": 256, "step": 1}),
                "multiplier": (
                    "FLOAT",
                    {"default": 1.0, "min": 0.01, "max": 8.0, "step": 0.01},
                ),
                "width": ("INT", {"default": 512, "min": 0, "max": _MAX_RESOLUTION, "step": 1}),
                "height": ("INT", {"default": 512, "min": 0, "max": _MAX_RESOLUTION, "step": 1}),
                "longer_size": (
                    "INT",
                    {"default": 512, "min": 0, "max": _MAX_RESOLUTION, "step": 1},
                ),
                "shorter_size": (
                    "INT",
                    {"default": 512, "min": 0, "max": _MAX_RESOLUTION, "step": 1},
                ),
                "multiple": ("INT", {"default": 8, "min": 1, "max": _MAX_RESOLUTION, "step": 1}),
                "crop": (CROP_OPTIONS, {"default": CROP_DISABLED}),
                "image_paths": ("STRING", {"multiline": True, "default": ""}),
            },
            "optional": {
                "match": ("IMAGE",),
                "match_mask": ("MASK",),
            },
        }

    @classmethod
    def IS_CHANGED(cls, image_paths, **kwargs):
        stamps = []
        for line in _path_lines(image_paths):
            path = resolve_image_file(line)
            if path is None:
                stamps.append(f"missing:{line}")
                continue
            try:
                stamps.append(_file_stamp(path))
            except OSError:
                stamps.append(f"unreadable:{line}")
        extra = [
            str(kwargs.get("scale_mode", "")),
            str(kwargs.get("scale_method", "")),
            str(kwargs.get("megapixels", "")),
            str(kwargs.get("resolution_steps", "")),
            str(kwargs.get("multiplier", "")),
            str(kwargs.get("width", "")),
            str(kwargs.get("height", "")),
            str(kwargs.get("longer_size", "")),
            str(kwargs.get("shorter_size", "")),
            str(kwargs.get("multiple", "")),
            str(kwargs.get("crop", "")),
        ]
        return "|".join(extra + stamps)

    @classmethod
    def VALIDATE_INPUTS(cls, image_paths, **_kwargs):
        lines = _path_lines(image_paths)
        if not lines:
            return "请先载入图像。"
        for line in lines:
            if resolve_image_file(line) is None:
                return f"找不到图像：{line}"
        return True

    def load_images(
        self,
        scale_mode,
        scale_method,
        megapixels,
        resolution_steps,
        multiplier,
        width,
        height,
        longer_size,
        shorter_size,
        multiple,
        crop,
        image_paths,
        match=None,
        match_mask=None,
    ):
        lines = _path_lines(image_paths)
        if not lines:
            raise RuntimeError("请先载入图像。")

        images = []
        for line in lines:
            path = resolve_image_file(line)
            if path is None:
                print(f"[多图加载] 跳过找不到的文件: {line}")
                continue
            try:
                tensor = load_tensor(path)
                scaled = apply_scale(
                    tensor,
                    scale_mode,
                    scale_method,
                    megapixels=megapixels,
                    resolution_steps=resolution_steps,
                    multiplier=multiplier,
                    width=width,
                    height=height,
                    longer_size=longer_size,
                    shorter_size=shorter_size,
                    multiple=multiple,
                    crop=crop,
                    match=match,
                    match_mask=match_mask,
                )
                try:
                    scaled.filename = os.path.basename(path)
                except Exception:
                    pass
                images.append(scaled)
            except Exception as exc:
                print(f"[多图加载] 无法加载 {line}: {exc}")

        if not images:
            raise RuntimeError("没有成功载入任何图像。")
        return (images,)


_ROUTES_READY = False


def _register_routes():
    global _ROUTES_READY
    if _ROUTES_READY:
        return
    try:
        from server import PromptServer
    except Exception:
        return

    try:
        routes = PromptServer.instance.routes
    except Exception:
        return
    if routes is None:
        return
    _ROUTES_READY = True

    try:
        _mount_routes(routes)
    except Exception as exc:
        _ROUTES_READY = False
        print(f"[多图加载] 路由注册失败: {exc}")


def _mount_routes(routes):
    from aiohttp import web

    @routes.post("/odinsam_images_load/info")
    async def image_info(request):
        try:
            data = await request.json()
            path = resolve_image_file(data.get("path", ""))
            if path is None:
                return web.json_response({"width": 0, "height": 0, "error": "not found"})
            with _open_image(path) as img:
                img = ImageOps.exif_transpose(img)
                width, height = img.size
            return web.json_response({"width": width, "height": height})
        except Exception as exc:
            return web.json_response({"width": 0, "height": 0, "error": str(exc)})

    @routes.get("/odinsam_images_load/thumbnail")
    async def thumbnail(request):
        from io import BytesIO

        raw = request.rel_url.query.get("path", "")
        path = resolve_image_file(raw)
        if path is None:
            return web.Response(status=404, text="not found")
        try:
            img = _open_image(path)
            try:
                img = ImageOps.exif_transpose(img).convert("RGB")
                img.thumbnail((160, 160), Image.Resampling.LANCZOS)
                buf = BytesIO()
                img.save(buf, format="PNG")
            finally:
                img.close()
            return web.Response(
                body=buf.getvalue(),
                content_type="image/png",
                headers={"Cache-Control": "public, max-age=3600"},
            )
        except Exception:
            return web.Response(status=404, text="unreadable")


_register_routes()

NODE_CLASS_MAPPINGS = {"ImagesLoad": ImagesLoad}
NODE_DISPLAY_NAME_MAPPINGS = {"ImagesLoad": "多图加载 (OdinSam)"}

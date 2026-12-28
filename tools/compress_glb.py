"""
将腾讯混元 3D 导出的大体积 .glb（例如 4K PNG 贴图 32MB）一键压缩至 1024x1024 JPEG/PNG 贴图，
通常可压到 1~2 MB，适合 GitHub Pages 与双人分屏 60 FPS 加载。

用法：
  python tools/compress_glb.py <输入.glb> <输出.glb> [--size 1024] [--quality 86]
"""
import argparse
import json
import os
import struct
import cv2
import numpy as np


def pad4(data: bytes, fill: bytes = b"\x00") -> bytes:
    rem = len(data) % 4
    return data if rem == 0 else data + fill * (4 - rem)


def compress_glb(src_path: str, dst_path: str, max_size: int = 1024, quality: int = 86) -> None:
    with open(src_path, "rb") as f:
        magic, ver, _ = struct.unpack("<4sII", f.read(12))
        if magic != b"glTF" or ver != 2:
            raise ValueError("不是有效的 glTF 2.0 .glb 文件")
        json_len, json_type = struct.unpack("<I4s", f.read(8))
        if json_type != b"JSON":
            raise ValueError("缺少 JSON chunk")
        gltf = json.loads(f.read(json_len).decode("utf-8"))
        bin_len, bin_type = struct.unpack("<I4s", f.read(8))
        if bin_type != b"BIN\x00":
            raise ValueError("缺少 BIN chunk")
        bin_data = f.read(bin_len)

    bvs = gltf.get("bufferViews", [])
    images = gltf.get("images", [])
    img_bv_indices = {img["bufferView"] for img in images if "bufferView" in img}

    # 识别哪些图片是法线贴图（法线图保持 PNG 无损，防止法线阶梯；其余图走 JPEG 节省体积）
    normal_img_indices = set()
    texs = gltf.get("textures", [])
    for mat in gltf.get("materials", []):
        nt = mat.get("normalTexture")
        if nt and "index" in nt:
            t = texs[nt["index"]]
            if "source" in t:
                normal_img_indices.add(t["source"])

    bv_to_img = {img["bufferView"]: i for i, img in enumerate(images) if "bufferView" in img}

    new_bin = bytearray()
    for bi, bv in enumerate(bvs):
        off = bv.get("byteOffset", 0)
        length = bv["byteLength"]
        chunk = bin_data[off : off + length]

        if bi in img_bv_indices:
            img_idx = bv_to_img[bi]
            arr = cv2.imdecode(np.frombuffer(chunk, np.uint8), cv2.IMREAD_UNCHANGED)
            if arr is not None:
                h, w = arr.shape[:2]
                if max(h, w) > max_size:
                    scale = max_size / float(max(h, w))
                    nw, nh = max(1, int(round(w * scale))), max(1, int(round(h * scale)))
                    arr = cv2.resize(arr, (nw, nh), interpolation=cv2.INTER_AREA)

                has_alpha = arr.ndim == 3 and arr.shape[2] == 4
                is_normal = img_idx in normal_img_indices
                if is_normal or has_alpha:
                    ok, enc = cv2.imencode(".png", arr, [cv2.IMWRITE_PNG_COMPRESSION, 9])
                    if ok:
                        chunk = enc.tobytes()
                        images[img_idx]["mimeType"] = "image/png"
                else:
                    ok, enc = cv2.imencode(".jpg", arr, [cv2.IMWRITE_JPEG_QUALITY, quality])
                    if ok:
                        chunk = enc.tobytes()
                        images[img_idx]["mimeType"] = "image/jpeg"

        # 4 字节对齐写入新 BIN
        padded_off = len(pad4(new_bin))
        if padded_off > len(new_bin):
            new_bin.extend(b"\x00" * (padded_off - len(new_bin)))
        bv["byteOffset"] = len(new_bin)
        bv["byteLength"] = len(chunk)
        new_bin.extend(chunk)

    new_bin_bytes = pad4(bytes(new_bin), b"\x00")
    if gltf.get("buffers"):
        gltf["buffers"][0]["byteLength"] = len(new_bin_bytes)

    new_json_bytes = pad4(json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8"), b" ")
    total_len = 12 + 8 + len(new_json_bytes) + 8 + len(new_bin_bytes)

    os.makedirs(os.path.dirname(os.path.abspath(dst_path)), exist_ok=True)
    with open(dst_path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total_len))
        f.write(struct.pack("<I4s", len(new_json_bytes), b"JSON"))
        f.write(new_json_bytes)
        f.write(struct.pack("<I4s", len(new_bin_bytes), b"BIN\x00"))
        f.write(new_bin_bytes)

    src_mb = os.path.getsize(src_path) / (1024 * 1024)
    dst_mb = os.path.getsize(dst_path) / (1024 * 1024)
    print(f"OK: {src_mb:.2f} MB -> {dst_mb:.2f} MB ({dst_path})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("src", help="输入 .glb 路径")
    parser.add_argument("dst", help="输出 .glb 路径")
    parser.add_argument("--size", type=int, default=1024, help="最大贴图边长")
    parser.add_argument("--quality", type=int, default=86, help="JPEG 压缩质量")
    args = parser.parse_args()
    compress_glb(args.src, args.dst, args.size, args.quality)

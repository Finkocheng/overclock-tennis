"""
GLB 处理流水线：支持按 X 轴质心切片（从三视图合并模型中切出正面单人）、
X/Z 居中与脚底 y=0 对齐、紧凑顶点重映射（自动降 uint16 索引）及贴图压缩至 1024x1024。

用法：
  python tools/process_glb.py <输入.glb> <输出.glb> [--slice-x-max -0.105] [--recenter] [--size 1024] [--quality 86]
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


def read_glb(path: str):
    with open(path, "rb") as f:
        magic, ver, _ = struct.unpack("<4sII", f.read(12))
        if magic != b"glTF" or ver != 2:
            raise ValueError(f"不是有效的 glTF 2.0 .glb: {path}")
        json_len, json_type = struct.unpack("<I4s", f.read(8))
        if json_type != b"JSON":
            raise ValueError("缺少 JSON chunk")
        gltf = json.loads(f.read(json_len).decode("utf-8"))
        bin_len, bin_type = struct.unpack("<I4s", f.read(8))
        if bin_type != b"BIN\x00":
            raise ValueError("缺少 BIN chunk")
        bin_data = f.read(bin_len)
    return gltf, bin_data


def comp_info(comp_type: int):
    mapping = {
        5120: (np.int8, 1),
        5121: (np.uint8, 1),
        5122: (np.int16, 2),
        5123: (np.uint16, 2),
        5125: (np.uint32, 4),
        5126: (np.float32, 4),
    }
    if comp_type not in mapping:
        raise ValueError(f"不支持的 componentType: {comp_type}")
    return mapping[comp_type]


def type_count(acc_type: str) -> int:
    return {
        "SCALAR": 1,
        "VEC2": 2,
        "VEC3": 3,
        "VEC4": 4,
        "MAT2": 4,
        "MAT3": 9,
        "MAT4": 16,
    }[acc_type]


def read_accessor_array(gltf, bin_data: bytes, acc_idx: int) -> np.ndarray:
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    dtype, item_bytes = comp_info(acc["componentType"])
    n_comp = type_count(acc["type"])
    count = acc["count"]
    base_off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride")
    if stride and stride != item_bytes * n_comp:
        out = np.empty((count, n_comp), dtype=dtype)
        for i in range(count):
            row = np.frombuffer(bin_data, dtype=dtype, count=n_comp, offset=base_off + i * stride)
            out[i] = row
        return out
    arr = np.frombuffer(bin_data, dtype=dtype, count=count * n_comp, offset=base_off).copy()
    return arr.reshape((count, n_comp)) if n_comp > 1 else arr


def process_glb(
    src_path: str,
    dst_path: str,
    slice_x_max: float | None = None,
    slice_x_min: float | None = None,
    recenter: bool = True,
    max_size: int = 1024,
    quality: int = 86,
) -> None:
    gltf, bin_data = read_glb(src_path)
    bvs = gltf.get("bufferViews", [])
    accs = gltf.get("accessors", [])
    images = gltf.get("images", [])
    texs = gltf.get("textures", [])

    # 标记法线贴图（保持 PNG 无损，防止压缩伪影）
    normal_img_indices = set()
    for mat in gltf.get("materials", []):
        nt = mat.get("normalTexture")
        if nt and "index" in nt:
            t = texs[nt["index"]]
            if "source" in t:
                normal_img_indices.add(t["source"])

    # 对单网格单原语执行切片与居中
    bv_replacements: dict[int, bytes] = {}
    orig_tris = 0
    final_tris = 0
    final_verts = 0
    bbox_size = (0.0, 0.0, 0.0)
    bbox_min_y = 0.0

    # 为每个 accessor 拆分独立的非交错 bufferView，彻底避免 @gltf-transform 交错缓冲被覆盖
    bv_ref_count: dict[int, int] = {}
    for a in accs:
        if "bufferView" in a:
            bi = a["bufferView"]
            bv_ref_count[bi] = bv_ref_count.get(bi, 0) + 1

    def write_accessor_buffer(a_idx: int, raw_bytes: bytes) -> None:
        old_bv = accs[a_idx]["bufferView"]
        if bv_ref_count.get(old_bv, 0) > 1:
            # 该 bufferView 被多个 accessor 共享，新建独立 bufferView 存放当前数据
            new_bv_idx = len(bvs)
            bvs.append({"buffer": 0, "byteOffset": 0, "byteLength": len(raw_bytes)})
            bv_replacements[new_bv_idx] = raw_bytes
            accs[a_idx]["bufferView"] = new_bv_idx
            accs[a_idx]["byteOffset"] = 0
            bv_ref_count[old_bv] -= 1
            bv_ref_count[new_bv_idx] = 1
        else:
            bv_replacements[old_bv] = raw_bytes
            bvs[old_bv].pop("byteStride", None)
            accs[a_idx]["byteOffset"] = 0

    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs:
                continue
            pos_acc_idx = attrs["POSITION"]
            pos_arr = read_accessor_array(gltf, bin_data, pos_acc_idx).astype(np.float32)

            if "indices" in prim:
                idx_acc_idx = prim["indices"]
                idx_arr = read_accessor_array(gltf, bin_data, idx_acc_idx).astype(np.uint32).reshape(-1, 3)
            else:
                idx_arr = np.arange(len(pos_arr), dtype=np.uint32).reshape(-1, 3)
                idx_acc_idx = None

            orig_tris += len(idx_arr)

            if slice_x_max is not None or slice_x_min is not None:
                tri_cx = pos_arr[idx_arr, 0].mean(axis=1)
                mask = np.ones(len(idx_arr), dtype=bool)
                if slice_x_max is not None:
                    mask &= tri_cx < slice_x_max
                if slice_x_min is not None:
                    mask &= tri_cx > slice_x_min
                kept_tris = idx_arr[mask]
                if len(kept_tris) == 0:
                    raise ValueError("切片后没有保留任何三角形")

                used_old_verts, inverse = np.unique(kept_tris.reshape(-1), return_inverse=True)
                new_tris = inverse.reshape(-1, 3)

                for attr_name, a_idx in attrs.items():
                    a_arr = read_accessor_array(gltf, bin_data, a_idx)
                    sliced = a_arr[used_old_verts]
                    if attr_name == "POSITION":
                        pos_arr = sliced.astype(np.float32)
                    else:
                        write_accessor_buffer(a_idx, sliced.tobytes())
                        accs[a_idx]["count"] = int(len(sliced))

                if idx_acc_idx is not None:
                    if len(used_old_verts) <= 65535:
                        out_idx = new_tris.astype(np.uint16).reshape(-1)
                        accs[idx_acc_idx]["componentType"] = 5123
                    else:
                        out_idx = new_tris.astype(np.uint32).reshape(-1)
                        accs[idx_acc_idx]["componentType"] = 5125
                    write_accessor_buffer(idx_acc_idx, out_idx.tobytes())
                    accs[idx_acc_idx]["count"] = int(len(out_idx))
                    accs[idx_acc_idx]["min"] = [int(out_idx.min())]
                    accs[idx_acc_idx]["max"] = [int(out_idx.max())]
                final_tris += len(new_tris)
            else:
                # 即使不切片，若属性共享交错 bufferView，也先解交错保护
                for attr_name, a_idx in attrs.items():
                    if attr_name == "POSITION":
                        continue
                    if bv_ref_count.get(accs[a_idx]["bufferView"], 0) > 1:
                        a_arr = read_accessor_array(gltf, bin_data, a_idx)
                        write_accessor_buffer(a_idx, a_arr.tobytes())
                final_tris += len(idx_arr)

            if recenter:
                mn = pos_arr.min(axis=0)
                mx = pos_arr.max(axis=0)
                cx = float((mn[0] + mx[0]) * 0.5)
                cz = float((mn[2] + mx[2]) * 0.5)
                min_y = float(mn[1])
                pos_arr[:, 0] -= cx
                pos_arr[:, 1] -= min_y
                pos_arr[:, 2] -= cz

            mn = pos_arr.min(axis=0)
            mx = pos_arr.max(axis=0)
            write_accessor_buffer(pos_acc_idx, pos_arr.astype(np.float32).tobytes())
            accs[pos_acc_idx]["count"] = int(len(pos_arr))
            accs[pos_acc_idx]["min"] = [float(x) for x in mn]
            accs[pos_acc_idx]["max"] = [float(x) for x in mx]
            final_verts += len(pos_arr)
            bbox_size = (float(mx[0] - mn[0]), float(mx[1] - mn[1]), float(mx[2] - mn[2]))
            bbox_min_y = float(mn[1])

    # 贴图缩放与压缩
    bv_to_img = {img["bufferView"]: i for i, img in enumerate(images) if "bufferView" in img}
    tex_dims = []
    for bi, bv in enumerate(bvs):
        if bi in bv_replacements:
            continue
        if bi not in bv_to_img:
            continue
        img_idx = bv_to_img[bi]
        off = bv.get("byteOffset", 0)
        length = bv["byteLength"]
        chunk = bin_data[off : off + length]
        arr = cv2.imdecode(np.frombuffer(chunk, np.uint8), cv2.IMREAD_UNCHANGED)
        if arr is None:
            continue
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
                bv_replacements[bi] = enc.tobytes()
                images[img_idx]["mimeType"] = "image/png"
        else:
            ok, enc = cv2.imencode(".jpg", arr, [cv2.IMWRITE_JPEG_QUALITY, quality])
            if ok:
                bv_replacements[bi] = enc.tobytes()
                images[img_idx]["mimeType"] = "image/jpeg"
        tex_dims.append(f"{arr.shape[1]}x{arr.shape[0]}({images[img_idx]['mimeType'].split('/')[-1]})")

    # 4 字节对齐重排 BIN
    new_bin = bytearray()
    for bi, bv in enumerate(bvs):
        if bi in bv_replacements:
            chunk = bv_replacements[bi]
        else:
            off = bv.get("byteOffset", 0)
            chunk = bin_data[off : off + bv["byteLength"]]
        rem = len(new_bin) % 4
        if rem:
            new_bin.extend(b"\x00" * (4 - rem))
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
    print(
        f"PROCESSED {os.path.basename(dst_path)}: "
        f"{src_mb:.2f}MB -> {dst_mb:.2f}MB | "
        f"tris {orig_tris} -> {final_tris} | verts={final_verts} | "
        f"size=({bbox_size[0]:.3f},{bbox_size[1]:.3f},{bbox_size[2]:.3f}) minY={bbox_min_y:.4f} | "
        f"tex={tex_dims}"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("src", help="输入 .glb")
    parser.add_argument("dst", help="输出 .glb")
    parser.add_argument("--slice-x-max", type=float, default=None)
    parser.add_argument("--slice-x-min", type=float, default=None)
    parser.add_argument("--recenter", action="store_true")
    parser.add_argument("--size", type=int, default=1024)
    parser.add_argument("--quality", type=int, default=86)
    args = parser.parse_args()
    process_glb(args.src, args.dst, args.slice_x_max, args.slice_x_min, args.recenter, args.size, args.quality)

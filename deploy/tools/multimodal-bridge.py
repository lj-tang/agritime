#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""多模态桥接器：让只会文字输入的大模型为识图/语音子功能兜底。

背景（为什么要这个脚本）
------------------------
当前项目里：
  · 识图 /api/recognition 走 ComputeStub.identifyCrop()，返回写死的假候选；
  · 语音用浏览器 Web Speech API，只有普通话声学模型；
  · 后端大模型 LlmService 接的是 openPangu-2.0-flash，**纯文本模型，不能看图、不能听音**。

本脚本不依赖任何第三方 SDK，用"模态前置转换"的思路把多模态输入变成文字，
再交给纯文本大模型推理，从而给上面两个子功能提供一条真实可用的兜底链路：

    图片 ──[视觉描述: 本地启发式 / 可选视觉模型]──> 文字 ─┐
    语音 ──[ASR: 可选云/本地]────────────────────> 文字 ─┼─> 文本大模型(盘古) ─> JSON 候选
    方言词 ─[词表: dialect-map.json]─────────────> 标准词 ┘

三条设计原则
------------
1. 零强制依赖：只用 Python 标准库；可选能力（视觉模型 / 云 ASR / 本地 whisper）
   通过环境变量开关，没配就走本地启发式，绝不因为缺依赖而崩。
2. 每一级都降级：转换失败返回 degraded + reason，调用方据此回退到现有 stub 或人工搜索。
3. 输出契约与 /api/recognition 对齐：needConfirm / candidates / fallback，方便直接替换。

用法
----
  # 识图兜底：图片 -> 候选作物
  python3 deploy/tools/multimodal-bridge.py image --file photo.jpg
  python3 deploy/tools/multimodal-bridge.py image --file photo.jpg --name 洋柿子   # 带用户文字线索

  # 语音兜底：音频 -> 文字 -> 方言纠正 -> 标准词
  python3 deploy/tools/multimodal-bridge.py audio --file voice.wav --region 四川

  # 纯方言文本纠错（无音频时也能用）
  python3 deploy/tools/multimodal-bridge.py dialect --text 洋柿子 --region 四川

  # 离线自测（不联网，验证降级链与契约）
  python3 deploy/tools/multimodal-bridge.py selftest

环境变量（全部可选，取自后端同一套配置）
----------------------------------------
  LLM_API_URL      文本大模型 chat/completions 端点，默认华为云 MaaS
  LLM_API_KEY      密钥（对应 LLM_API_KEY）
  LLM_MODEL        模型名，默认 openPangu-2.0-flash
  LLM_TIMEOUT_MS   超时，默认 60000
  VISION_API_URL   可选：视觉大模型端点（能直接读图的模型）；配了就走它做图片描述
  VISION_MODEL     视觉模型名
  ASR_API_URL      可选：OpenAI 兼容 /audio/transcriptions 端点
  ASR_MODEL        语音转写模型名，默认 whisper-1
  WHISPER_BIN      可选：本地 whisper 可执行文件路径（离线 ASR）
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DIALECT_MAP = ROOT / "data" / "voice" / "dialect-map.json"

DEFAULT_LLM_URL = "https://api.modelarts-maas.com/v2/chat/completions"
DEFAULT_MODEL = "openPangu-2.0-flash"

# 识图提示词：只让模型做"候选推荐"，永远要求人工确认（与现有 needConfirm 恒 true 一致）
IMAGE_PROMPT = """你是农事助手。下面是一张农作物的描述。请根据描述推断它最可能是哪种作物，
只返回纯 JSON 数组，不要解释：
[{"crop":"作物名","confidence":0.0,"reason":"依据"}]
confidence 取 0-1，最多 3 个候选。无法确定时返回 []。
描述：
%s"""

# 语音提示词：把转写文本归一成标准作物名
VOICE_PROMPT = """你是农事助手。下面是用户说的话（可能含方言或口语）。请归一成标准作物名，
只返回纯 JSON 数组：[{"crop":"标准作物名","confidence":0.0}]
不是作物名时返回 []。
原话：%s"""


def env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def llm_config() -> dict:
    return {
        "url": env("LLM_API_URL", DEFAULT_LLM_URL),
        "key": env("LLM_API_KEY"),
        "model": env("LLM_MODEL", DEFAULT_MODEL),
        "timeout": int(env("LLM_TIMEOUT_MS", "60000")) / 1000.0,
    }


def post_json(url: str, payload: dict, headers: dict, timeout: float) -> str | None:
    """标准库 POST JSON，失败返回 None（不抛异常，交给上层降级）。"""
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST")
    req.add_header("Content-Type", "application/json; charset=UTF-8")
    for k, v in headers.items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read(2 * 1024 * 1024 + 1)
            if len(raw) > 2 * 1024 * 1024:
                return None
            return raw.decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001 - 兜底脚本必须吞异常
        print(f"[bridge] POST {url} 失败: {e}", file=sys.stderr)
        return None


# ---------------------------------------------------------------------------
# 模态一：图片 -> 文字描述
# ---------------------------------------------------------------------------

def image_to_description(path: Path, hint: str = "") -> tuple[str, bool, str]:
    """把图片转成文字描述。返回 (描述, 是否降级, 降级原因)。

    优先级：
      1. 配了 VISION_API_URL -> 调视觉模型直接描述（最准，需外部模型）
      2. 本地启发式 -> 解析图片尺寸/格式 + 可选 EXIF + 可选 OCR 文本
      3. 都没有可用信息 -> 返回基础描述，标记 degraded
    """
    if not path.exists():
        return "", True, f"图片不存在: {path}"

    vision_url = env("VISION_API_URL")
    if vision_url:
        desc = _vision_describe(path, vision_url)
        if desc:
            return (desc + (f"\n用户补充：{hint}" if hint else "")), False, ""

    parts: list[str] = []
    fmt, width, height = _read_image_header(path)
    if fmt:
        parts.append(f"一张 {fmt} 图片，尺寸 {width}×{height} 像素")
    else:
        parts.append("一张图片（格式未知）")

    exif = _read_exif_place(path)
    if exif:
        parts.append(f"EXIF 拍摄地：{exif}")

    ocr = _ocr_text(path)
    if ocr:
        parts.append(f"图中文字：{ocr}")

    if hint:
        parts.append(f"用户补充线索：{hint}")

    degraded = not (exif or ocr or hint)
    reason = "仅拿到基础图像信息，缺少可判别的文字线索" if degraded else ""
    return "；".join(parts), degraded, reason


def _vision_describe(path: Path, url: str) -> str | None:
    """可选：调用视觉大模型描述图片（OpenAI 兼容 messages + image_url）。"""
    key = env("LLM_API_KEY")
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    b64 = base64.b64encode(path.read_bytes()).decode("ascii")
    mime = "image/jpeg" if path.suffix.lower() in (".jpg", ".jpeg") else "image/png"
    payload = {
        "model": env("VISION_MODEL", "vision-model"),
        "messages": [{
            "role": "user",
            "content": [
                {"type": "text", "text": "用中文描述这张图里的农作物，重点说作物种类、颜色、形状、生长阶段。"},
                {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}},
            ],
        }],
        "temperature": 0.2,
    }
    resp = post_json(url, payload, headers, llm_config()["timeout"])
    return _content_of(resp) if resp else None


def _read_image_header(path: Path) -> tuple[str, int, int]:
    """纯标准库读 PNG/JPEG/GIF 的宽高，不依赖 Pillow。"""
    try:
        with path.open("rb") as f:
            head = f.read(64)
        if head.startswith(b"\x89PNG"):
            return "PNG", int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")
        if head.startswith(b"GIF8"):
            return "GIF", int.from_bytes(head[6:8], "little"), int.from_bytes(head[8:10], "little")
        if head.startswith(b"\xff\xd8"):
            with path.open("rb") as f:
                data = f.read(1024)
            i = 2
            while i < len(data) - 9:
                if data[i] != 0xFF:
                    i += 1
                    continue
                marker = data[i + 1]
                if marker in (0xC0, 0xC1, 0xC2):
                    h = int.from_bytes(data[i + 5:i + 7], "big")
                    w = int.from_bytes(data[i + 7:i + 9], "big")
                    return "JPEG", w, h
                ln = int.from_bytes(data[i + 2:i + 4], "big")
                i += 2 + ln
            return "JPEG", 0, 0
    except Exception as e:  # noqa: BLE001
        print(f"[bridge] 读图片头失败: {e}", file=sys.stderr)
    return "", 0, 0


def _read_exif_place(path: Path) -> str:
    """可选：从 EXIF 里找 GPS/地点文字，纯字节扫描，找到才返回。"""
    try:
        raw = path.read_bytes()[:200000]
        text = raw.decode("latin-1", "ignore")
        m = re.search(r"(?:GPS|Location|City|Place)[\x20-\x7e]{0,80}", text, re.I)
        return m.group(0).strip() if m else ""
    except Exception:  # noqa: BLE001
        return ""


def _ocr_text(path: Path) -> str:
    """可选：本机装了 tesseract 就做 OCR，没装返回空（不报错）。"""
    try:
        r = subprocess.run(
            ["tesseract", str(path), "stdout", "-l", "chi_sim+eng"],
            capture_output=True, timeout=15,
        )
        if r.returncode == 0:
            return r.stdout.decode("utf-8", "replace").strip()[:500]
    except (FileNotFoundError, subprocess.TimeoutExpired):
        pass
    return ""


# ---------------------------------------------------------------------------
# 模态二：语音 -> 文字（ASR）
# ---------------------------------------------------------------------------

def audio_to_text(path: Path) -> tuple[str, bool, str]:
    """语音转文字。返回 (文本, 是否降级, 原因)。三条路：云 ASR / 本地 whisper / 降级。"""
    if not path.exists():
        return "", True, f"音频不存在: {path}"

    asr_url = env("ASR_API_URL")
    if asr_url:
        text = _cloud_asr(path, asr_url)
        if text:
            return text, False, ""

    whisper = env("WHISPER_BIN")
    if whisper:
        text = _local_whisper(path, whisper)
        if text:
            return text, False, ""

    return "", True, "未配置 ASR_API_URL / WHISPER_BIN，无法转写；请用浏览器 Web Speech API 或配置 ASR"


def _cloud_asr(path: Path, url: str) -> str | None:
    """OpenAI 兼容音频转写：multipart/form-data，标准库手写。"""
    boundary = "----bridgeBoundary"
    model = env("ASR_MODEL", "whisper-1")
    body = b""
    body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{model}\r\n".encode()
    body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.wav\"\r\n"
    body += b"Content-Type: audio/wav\r\n\r\n" + path.read_bytes() + b"\r\n"
    body += f"--{boundary}--\r\n".encode()
    req = urllib.request.Request(url, data=body, method="POST")
    req.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    key = env("LLM_API_KEY")
    if key:
        req.add_header("Authorization", f"Bearer {key}")
    try:
        with urllib.request.urlopen(req, timeout=llm_config()["timeout"]) as resp:
            data = json.loads(resp.read().decode("utf-8", "replace"))
            return data.get("text") or None
    except Exception as e:  # noqa: BLE001
        print(f"[bridge] 云 ASR 失败: {e}", file=sys.stderr)
        return None


def _local_whisper(path: Path, binary: str) -> str | None:
    try:
        r = subprocess.run(
            [binary, str(path), "--model", "tiny", "--language", "zh", "--output_format", "txt", "--output_dir", str(path.parent)],
            capture_output=True, timeout=180,
        )
        txt = path.with_suffix(".txt")
        if r.returncode == 0 and txt.exists():
            return txt.read_text(encoding="utf-8", errors="replace").strip()
    except Exception as e:  # noqa: BLE001
        print(f"[bridge] 本地 whisper 失败: {e}", file=sys.stderr)
    return None


# ---------------------------------------------------------------------------
# 模态三：方言文本纠错（已有词表）
# ---------------------------------------------------------------------------

def correct_dialect(text: str, region: str = "") -> dict:
    """按地区把方言词纠回标准作物名。返回 {text, matched, corrections, region}。"""
    result = {"text": text, "matched": False, "corrections": [], "region": region}
    if not DIALECT_MAP.exists():
        return result
    try:
        data = json.loads(DIALECT_MAP.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return result

    candidates = data.get("regions", [])
    if region:
        candidates = [r for r in candidates
                      if region in r.get("name", "") or region in r.get("provinces", [])
                      or r.get("id") == region] or candidates

    out = text
    for r in candidates:
        for w in r.get("words", []):
            src, dst = w.get("from", ""), w.get("to", "")
            if src and src in out:
                out = out.replace(src, dst)
                result["corrections"].append({"from": src, "to": dst})
                result["region"] = r.get("name", region)
    result["text"] = out
    result["matched"] = bool(result["corrections"])
    return result


# ---------------------------------------------------------------------------
# 文本大模型推理 -> JSON 候选
# ---------------------------------------------------------------------------

def ask_llm(prompt: str) -> tuple[list, bool, str]:
    """调纯文本大模型，返回 (候选列表, 是否降级, 原因)。"""
    cfg = llm_config()
    if not cfg["key"] or not cfg["url"]:
        return [], True, "未配置 LLM_API_KEY / LLM_API_URL，跳过大模型"
    payload = {
        "model": cfg["model"],
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.3,
    }
    resp = post_json(cfg["url"], payload, {"Authorization": f"Bearer {cfg['key']}"}, cfg["timeout"])
    content = _content_of(resp)
    if not content:
        return [], True, "大模型无有效响应"
    arr = _extract_json_array(content)
    if arr is None:
        return [], True, "大模型响应不是 JSON 数组"
    return arr, False, ""


def _content_of(resp: str | None) -> str | None:
    if not resp:
        return None
    try:
        data = json.loads(resp)
        return data["choices"][0]["message"]["content"]
    except Exception:  # noqa: BLE001
        return None


def _extract_json_array(content: str) -> list | None:
    s = content.strip()
    s = re.sub(r"^```(?:json)?\s*|\s*```$", "", s)
    a, b = s.find("["), s.rfind("]")
    if a < 0 or b <= a:
        return None
    try:
        parsed = json.loads(s[a:b + 1])
        return parsed if isinstance(parsed, list) else None
    except Exception:  # noqa: BLE001
        return None


# ---------------------------------------------------------------------------
# 编排：输出与 /api/recognition 对齐的契约
# ---------------------------------------------------------------------------

def result(candidates: list, degraded: bool, reason: str, modality: str, **extra) -> dict:
    normalized = []
    for c in candidates:
        if not isinstance(c, dict):
            continue
        crop = str(c.get("crop") or c.get("name") or "").strip()
        if not crop:
            continue
        try:
            conf = float(c.get("confidence", 0.5))
        except (TypeError, ValueError):
            conf = 0.5
        item = {"crop": crop, "confidence": round(conf, 3)}
        if c.get("reason"):
            item["reason"] = str(c["reason"])
        normalized.append(item)
    normalized.sort(key=lambda x: x["confidence"], reverse=True)
    out = {
        "needConfirm": "true",
        "candidates": normalized[:3],
        "fallback": "none" if normalized else "search",
        "modality": modality,
        "degraded": degraded,
        "reason": reason,
    }
    out.update(extra)
    return out


def run_image(path: Path, hint: str = "") -> dict:
    desc, degraded, reason = image_to_description(path, hint)
    if not desc:
        return result([], True, reason or "无法生成图片描述", "image")
    arr, llm_degraded, llm_reason = ask_llm(IMAGE_PROMPT % desc)
    return result(arr, degraded or llm_degraded, "；".join(x for x in (reason, llm_reason) if x), "image",
                  description=desc[:500])


def run_audio(path: Path, region: str = "") -> dict:
    transcript, degraded, reason = audio_to_text(path)
    if not transcript:
        return result([], True, reason or "无法转写音频", "audio")
    corrected = correct_dialect(transcript, region)
    arr, llm_degraded, llm_reason = ask_llm(VOICE_PROMPT % corrected["text"])
    return result(arr, degraded or llm_degraded, "；".join(x for x in (reason, llm_reason) if x), "audio",
                  transcript=transcript, corrected=corrected)


# ---------------------------------------------------------------------------
# 自测：离线跑，不联网，验证降级链与输出契约
# ---------------------------------------------------------------------------

def selftest() -> int:
    checks = []

    def check(name: str, cond: bool) -> None:
        checks.append((name, bool(cond)))
        print(("  ok   " if cond else "  FAIL ") + name)

    print("== 方言纠错 ==")
    d1 = correct_dialect("我想种洋柿子", "四川")
    check("西南官话 洋柿子→番茄", d1["text"] == "我想种番茄" and d1["matched"])
    d2 = correct_dialect("苞谷", "云南")
    check("西南官话 苞谷→玉米", d2["text"] == "玉米")
    d3 = correct_dialect("洋柿子", "")
    check("无地区时仍可纠", d3["matched"])
    d4 = correct_dialect("随便一句话", "四川")
    check("无匹配不误改", not d4["matched"] and d4["text"] == "随便一句话")

    print("== 图片头解析 ==")
    png = ROOT / ".build-tmp" / "bridge-test.png"
    png.parent.mkdir(exist_ok=True)
    # 最小 1x1 PNG
    png.write_bytes(base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
    fmt, w, h = _read_image_header(png)
    check("PNG 宽高=1x1", fmt == "PNG" and w == 1 and h == 1)
    desc, deg, _ = image_to_description(png, "大蒜")
    check("图片描述含用户线索", "大蒜" in desc and deg is False)
    png.unlink(missing_ok=True)

    print("== 语音降级 ==")
    fake_wav = ROOT / ".build-tmp" / "bridge-test.wav"
    fake_wav.parent.mkdir(exist_ok=True)
    fake_wav.write_bytes(b"RIFF" + b"\x00" * 36)  # 仅占位，让 exists() 通过以测 ASR 未配置分支
    a, deg, why = audio_to_text(fake_wav)
    check("无 ASR 配置时降级不崩", a == "" and deg is True and "ASR" in why)
    fake_wav.unlink(missing_ok=True)

    print("== 输出契约 ==")
    r = result([{"crop": "番茄", "confidence": 0.9}, {"crop": "玉米", "confidence": "x"}], False, "", "image")
    check("needConfirm 恒 true", r["needConfirm"] == "true")
    check("候选按置信度排序", r["candidates"][0]["crop"] == "番茄")
    check("非法置信度回落 0.5", r["candidates"][1]["confidence"] == 0.5)
    r2 = result([], True, "x", "audio")
    check("无候选时 fallback=search", r2["fallback"] == "search")

    ok = sum(1 for _, c in checks if c)
    print(f"\n自测：{ok}/{len(checks)} 通过")
    return 0 if ok == len(checks) else 1


def main() -> int:
    p = argparse.ArgumentParser(description="多模态桥接器（识图/语音兜底）")
    sub = p.add_subparsers(dest="cmd", required=True)

    pi = sub.add_parser("image", help="图片 -> 候选作物")
    pi.add_argument("--file", required=True)
    pi.add_argument("--name", default="", help="用户文字线索（可选）")

    pa = sub.add_parser("audio", help="音频 -> 候选作物")
    pa.add_argument("--file", required=True)
    pa.add_argument("--region", default="", help="地区名，用于方言纠错（可选）")

    pd = sub.add_parser("dialect", help="方言文本纠错")
    pd.add_argument("--text", required=True)
    pd.add_argument("--region", default="")

    sub.add_parser("selftest", help="离线自测")

    args = p.parse_args()
    if args.cmd == "image":
        print(json.dumps(run_image(Path(args.file), args.name), ensure_ascii=False, indent=2))
    elif args.cmd == "audio":
        print(json.dumps(run_audio(Path(args.file), args.region), ensure_ascii=False, indent=2))
    elif args.cmd == "dialect":
        print(json.dumps(correct_dialect(args.text, args.region), ensure_ascii=False, indent=2))
    elif args.cmd == "selftest":
        return selftest()
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""静态全仓审计：JSON / HTML id / JS / Python / 危险写法。

用法：
  python3 deploy/tools/static-audit.py

退出码：有 error 时 1；只有 warning 时 0。
"""
import ast
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
errors = []
warnings = []


def rel(p):
    return p.relative_to(ROOT).as_posix()


def err(msg):
    errors.append(msg)


def warn(msg):
    warnings.append(msg)


def files(ext):
    skip = {'.git', 'node_modules', '__pycache__', 'build', '.build-tmp', '.tmp',
            '.dev', '.codeartsdoer', '.workbuddy-ai'}
    for base, dirs, names in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in skip]
        for n in names:
            if n.endswith(ext):
                yield Path(base) / n


# 1. JSON 必须可解析
for p in files('.json'):
    try:
        json.loads(p.read_text(encoding='utf-8-sig'))
    except Exception as e:
        err(f'JSON 解析失败 {rel(p)}: {e}')

# 1b. 用户可见字段不得出现具体药剂 formulation（商品名/剂量）
formulation = re.compile(r'(乳油|可湿性粉剂|可湿粉|悬浮剂|水分散粒剂|微乳剂|可分散油悬浮剂)')
runtime_guidance = {
    ROOT / 'backend' / 'crop-protocols.json',
    ROOT / 'data' / 'guidance' / 'guidance.json',
}
for p in runtime_guidance:
    try:
        data = json.loads(p.read_text(encoding='utf-8-sig'))
    except Exception:
        continue

    def walk(o, path=''):
        if isinstance(o, dict):
            for k, v in o.items():
                if k in ('solution', 'dosage', 'desc', 'suggest') and isinstance(v, str) and formulation.search(v):
                    err(f'面向用户的字段仍含具体药剂/剂量 {rel(p)}{path}/{k}: {v[:80]}')
                else:
                    walk(v, path + '/' + k)
        elif isinstance(o, list):
            for i, v in enumerate(o):
                walk(v, path + '/' + str(i))
    walk(data)

# 2. HTML 重复 id
html_ids = {}
for p in files('.html'):
    ids = re.findall(r'\bid=["\']([^"\']+)["\']', p.read_text(encoding='utf-8', errors='ignore'))
    html_ids[p] = set(ids)
    seen = set()
    for i in ids:
        if i in seen:
            err(f'HTML 重复 id {rel(p)}: {i}')
        seen.add(i)

all_ids = set().union(*html_ids.values()) if html_ids else set()

# 3. getElementById / querySelector('#id') 引用是否至少在某个 HTML 出现
id_refs = {}
for p in files('.js'):
    if p.name == 'home.js':
        continue  # bundle 与源文件重复，不重复统计
    text = p.read_text(encoding='utf-8', errors='ignore')
    refs = re.findall(r"getElementById\(['\"]([^'\"]+)['\"]\)", text)
    refs += re.findall(r"querySelector\(['\"]#([A-Za-z0-9_-]+)", text)
    for r in refs:
        id_refs.setdefault(r, []).append(rel(p))
missing = {k: v for k, v in id_refs.items() if k not in all_ids}
for k, v in sorted(missing.items()):
    warn(f'JS 引用了未在任何 HTML 定义的 id: #{k} <- {", ".join(v[:3])}')

# 4. Python 语法
for p in files('.py'):
    try:
        ast.parse(p.read_text(encoding='utf-8-sig'), filename=str(p))
    except SyntaxError as e:
        err(f'Python 语法错误 {rel(p)}:{e.lineno}: {e.msg}')

# 5. JS 语法（node --check）
for p in files('.js'):
    try:
        r = subprocess.run(['node', '--check', str(p)], capture_output=True, text=True, timeout=20)
        if r.returncode != 0:
            err(f'JS 语法错误 {rel(p)}: {r.stderr.strip().splitlines()[0] if r.stderr.strip() else "unknown"}')
    except FileNotFoundError:
        warn('node 不在 PATH，跳过 JS 语法检查')
        break
    except subprocess.TimeoutExpired:
        warn(f'JS 语法检查超时 {rel(p)}')

# 6. 危险写法（只告警，人工复核）
for p in files('.js'):
    text = p.read_text(encoding='utf-8', errors='ignore')
    if 'eval(' in text:
        warn(f'出现 eval(): {rel(p)}')
    if 'document.write(' in text:
        warn(f'出现 document.write(): {rel(p)}')
    if re.search(r'innerHTML\s*[^;]*\+\s*(nickname|name|username|title|content|value)', text):
        warn(f'疑似 innerHTML 拼接用户数据: {rel(p)}')

print(f'审计文件：HTML {len(html_ids)}，JS {len(list(files(".js")))}，Python {len(list(files(".py")))}，JSON {len(list(files(".json")))}')
if warnings:
    print(f'\n[warning] {len(warnings)} 项：')
    for w in warnings[:80]:
        print('  - ' + w)
    if len(warnings) > 80:
        print(f'  ... 还有 {len(warnings) - 80} 项')
if errors:
    print(f'\n[error] {len(errors)} 项：')
    for e in errors:
        print('  - ' + e)
    sys.exit(1)
print('\nSTATIC AUDIT PASS')

#!/usr/bin/env python3
"""
[문제은행] 시트(또는 TSV 파일) → data/questions.js 변환기

쓰는 법
  python3 tools/tsv2js.py 문제은행.tsv            # data/questions.js를 새로 만든다 (덮어씀)
  python3 tools/tsv2js.py 추가문제.tsv --append   # 기존 문제 뒤에 덧붙인다 (ID 중복은 건너뜀)

TSV는 구글 시트에서 [파일 → 다운로드 → 탭으로 구분된 값(.tsv)]로 받은 것.
열 순서(19열): ID 소단원 차시 배움주제 난이도 유형 문제 보기1 보기2 보기3 보기4 정답 인정답안 해설 쪽 사용 과목 분류 그림(선택)
첫 줄이 머리글이면 자동으로 건너뛰고, ID가 비어 있으면 '소단원-번호'로 채운다.
"""
import csv, io, json, re, sys, os

COLS = ['ID', '소단원', '차시', '배움주제', '난이도', '유형', '문제', '보기1', '보기2', '보기3', '보기4',
        '정답', '인정답안', '해설', '쪽', '사용', '과목', '분류', '그림']
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'questions.js')


def read_rows(path):
    raw = open(path, encoding='utf-8-sig').read()
    rows = list(csv.reader(io.StringIO(raw), delimiter='\t'))
    out = []
    for r in rows:
        r = [c.strip() for c in r] + [''] * (len(COLS) - len(r))
        r = r[:len(COLS)]
        if r[0] == 'ID' or not any(r):
            continue
        if not r[6]:            # 문제가 없는 줄은 건너뜀
            continue
        out.append(r)
    return out


def load_existing():
    if not os.path.exists(OUT):
        return []
    txt = open(OUT, encoding='utf-8').read()
    m = re.search(r'window\.QBANK\s*=\s*(\[.*\]);', txt, re.S)
    return json.loads(m.group(1)) if m else []


def check(r):
    errs = []
    if r[4] not in ('하', '중', '상'): errs.append('난이도')
    if r[5] not in ('단답', 'OX', '객관식'): errs.append('유형')
    if r[5] == 'OX' and r[11].upper() not in ('O', 'X'): errs.append('OX 정답')
    if r[5] == '객관식':
        a = re.sub(r'[^1-4]', '', r[11])
        if not a or not r[6 + int(a)]: errs.append('객관식 정답 번호')
    if not r[1] or not r[2] or not r[11]: errs.append('소단원/차시/정답')
    return errs


def fill_ids(rows, existing):
    used = {r[0] for r in existing if r[0]}
    mx = {}
    for r in existing + rows:
        m = re.match(r'^(.*)-(\d+)$', r[0] or '')
        if m: mx[m.group(1)] = max(mx.get(m.group(1), 0), int(m.group(2)))
    for r in rows:
        if not r[0]:
            n = mx.get(r[1], 0) + 1
            mx[r[1]] = n
            r[0] = '%s-%03d' % (r[1], n)
    return used


def write(rows):
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    lines = [json.dumps(r, ensure_ascii=False) for r in rows]
    body = ',\n'.join(lines)
    js = ('/* 도전! 골든벨 — 기본 문제은행 (' + str(len(rows)) + '문항)\n'
          ' * 한 줄 = 문제 하나. 열 순서는 아래 QBANK_COLS 그대로 (원래 [문제은행] 시트와 같다)\n'
          ' * 새 문제는 맨 아래에 같은 모양으로 한 줄 추가하거나, tools/tsv2js.py로 TSV를 덧붙인다.\n'
          ' * 사용 칸을 "N"으로 바꾸면 지우지 않고 출제에서 뺀다. */\n'
          'window.QBANK_COLS = ' + json.dumps(COLS, ensure_ascii=False) + ';\n'
          'window.QBANK = [\n' + body + '\n];\n')
    open(OUT, 'w', encoding='utf-8').write(js)


def main():
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(1)
    rows = read_rows(sys.argv[1])
    existing = load_existing() if '--append' in sys.argv else []
    used = fill_ids(rows, existing)
    added, skipped, bad = [], 0, 0
    for r in rows:
        if r[0] in used:
            skipped += 1; continue
        e = check(r)
        if e:
            bad += 1; print('⚠️  형식 확인:', r[0], '-', ', '.join(e))
        used.add(r[0]); added.append(r)
    write(existing + added)
    print('완료: %d문항 추가 (중복 건너뜀 %d, 형식 경고 %d) → 총 %d문항' % (len(added), skipped, bad, len(existing) + len(added)))


if __name__ == '__main__':
    main()

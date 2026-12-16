#!/usr/bin/env python3
"""Combine recipes/*.json into index.json, which the site loads."""
import json, pathlib


def build():
    recipes = [json.loads(p.read_text(encoding='utf-8')) for p in sorted(pathlib.Path('recipes').glob('*.json'))]
    pathlib.Path('index.json').write_text(json.dumps({'recipes': recipes}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return len(recipes)


if __name__ == '__main__':
    print(build(), 'recipes indexed')

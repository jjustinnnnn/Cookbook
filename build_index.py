#!/usr/bin/env python3
"""Combine recipes/*.json and menus/*.json into index.json, which the site loads."""
import json, pathlib


def load(folder):
    return [json.loads(p.read_text(encoding='utf-8')) for p in sorted(pathlib.Path(folder).glob('*.json'))]


def build():
    recipes, menus = load('recipes'), load('menus')
    pathlib.Path('index.json').write_text(json.dumps({'recipes': recipes, 'menus': menus}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return len(recipes)


if __name__ == '__main__':
    print(build(), 'recipes indexed')

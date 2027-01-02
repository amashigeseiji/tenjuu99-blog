import { test } from 'node:test';
import assert from 'node:assert';
import {
  buildCategoryTree, getCategoryTree, getCategoryPages, getCategoryPagesRecursive,
  normalizeCategoryPath, categorySystemsOf, isInCategorySystem,
} from '../../packages/category/helper/category.js';

// ========================================
// buildCategoryTree関数のテスト
// ========================================

test('buildCategoryTree - 空のallDataで空オブジェクトを返す', () => {
  const result = buildCategoryTree({}, {});
  assert.deepStrictEqual(result, {});
});

test('buildCategoryTree - 単一カテゴリーを正しく構築する', () => {
  const allData = {
    'art/sample': {
      name: 'art/sample',
      category: ['Art']
    }
  };

  const config = {};
  const result = buildCategoryTree(allData, config);

  assert.ok(result['/art']);
  assert.strictEqual(result['/art'].title, 'Art');
  assert.deepStrictEqual(result['/art'].path, ['Art']);
  assert.deepStrictEqual(result['/art'].pages, ['art/sample']);
});

test('buildCategoryTree - 階層カテゴリーを正しく構築する', () => {
  const allData = {
    'art/painting/sample': {
      name: 'art/painting/sample',
      category: ['Art', 'Painting']
    }
  };

  const config = {};
  const result = buildCategoryTree(allData, config);

  assert.ok(result['/art']);
  assert.ok(result['/art/painting']);
  assert.strictEqual(result['/art'].title, 'Art');
  assert.strictEqual(result['/art/painting'].title, 'Painting');
  assert.deepStrictEqual(result['/art'].path, ['Art']);
  assert.deepStrictEqual(result['/art/painting'].path, ['Art', 'Painting']);
});

test('buildCategoryTree - 複数ページが同じカテゴリーに属する', () => {
  const allData = {
    'art/sample1': {
      name: 'art/sample1',
      category: ['Art']
    },
    'art/sample2': {
      name: 'art/sample2',
      category: ['Art']
    }
  };

  const config = {};
  const result = buildCategoryTree(allData, config);

  assert.ok(result['/art']);
  assert.deepStrictEqual(result['/art'].pages, ['art/sample1', 'art/sample2']);
});

test('buildCategoryTree - カテゴリーがないページは無視する', () => {
  const allData = {
    'no-category': {
      name: 'no-category'
    },
    'art/sample': {
      name: 'art/sample',
      category: ['Art']
    }
  };

  const config = {};
  const result = buildCategoryTree(allData, config);

  assert.ok(result['/art']);
  assert.strictEqual(Object.keys(result).length, 1);
});

test('buildCategoryTree - max_depth を尊重する', () => {
  const allData = {
    'deep/page': {
      name: 'deep/page',
      category: ['Level1', 'Level2', 'Level3', 'Level4']
    }
  };

  const config = {
    category: {
      max_depth: 2
    }
  };

  const result = buildCategoryTree(allData, config);

  assert.ok(result['/level1']);
  assert.ok(result['/level1/level2']);
  assert.strictEqual(result['/level1/level2/level3'], undefined);
});

test('buildCategoryTree - url_case: lower でURLを小文字化する', () => {
  const allData = {
    'art/sample': {
      name: 'art/sample',
      category: ['Art', 'Painting']
    }
  };

  const config = {
    category: {
      url_case: 'lower'
    }
  };

  const result = buildCategoryTree(allData, config);

  assert.ok(result['/art']);
  assert.ok(result['/art/painting']);
  assert.strictEqual(result['/Art'], undefined);
});

test('buildCategoryTree - url_case: original でURLを元のまま保持する', () => {
  const allData = {
    'art/sample': {
      name: 'art/sample',
      category: ['Art', 'Painting']
    }
  };

  const config = {
    category: {
      url_case: 'original'
    }
  };

  const result = buildCategoryTree(allData, config);

  assert.ok(result['/Art']);
  assert.ok(result['/Art/Painting']);
  assert.strictEqual(result['/art'], undefined);
});

test('buildCategoryTree - 異なるカテゴリーパスが正しく分離される', () => {
  const allData = {
    'art/painting/sample1': {
      name: 'art/painting/sample1',
      category: ['Art', 'Painting']
    },
    'art/sculpture/sample2': {
      name: 'art/sculpture/sample2',
      category: ['Art', 'Sculpture']
    }
  };

  const config = {};
  const result = buildCategoryTree(allData, config);

  assert.ok(result['/art']);
  assert.ok(result['/art/painting']);
  assert.ok(result['/art/sculpture']);
  assert.deepStrictEqual(result['/art'].pages, ['art/painting/sample1', 'art/sculpture/sample2']);
  assert.deepStrictEqual(result['/art/painting'].pages, ['art/painting/sample1']);
  assert.deepStrictEqual(result['/art/sculpture'].pages, ['art/sculpture/sample2']);
});

test('buildCategoryTree - children が正しく計算される', () => {
  const allData = {
    'art/painting/sample': {
      name: 'art/painting/sample',
      category: ['Art', 'Painting']
    },
    'art/sculpture/sample': {
      name: 'art/sculpture/sample',
      category: ['Art', 'Sculpture']
    }
  };

  const config = {};
  const result = buildCategoryTree(allData, config);

  // /art の children には /art/painting と /art/sculpture が含まれるべき
  assert.ok(result['/art'].children['/art/painting']);
  assert.ok(result['/art'].children['/art/sculpture']);
  assert.strictEqual(Object.keys(result['/art'].children).length, 2);

  // /art/painting と /art/sculpture には children がない
  assert.strictEqual(Object.keys(result['/art/painting'].children).length, 0);
  assert.strictEqual(Object.keys(result['/art/sculpture'].children).length, 0);
});

test('buildCategoryTree - 深い階層の children が正しく計算される', () => {
  const allData = {
    'tech/frontend/react/sample': {
      name: 'tech/frontend/react/sample',
      category: ['Tech', 'Frontend', 'React']
    }
  };

  const config = {};
  const result = buildCategoryTree(allData, config);

  assert.ok(result['/tech'].children['/tech/frontend']);
  assert.ok(result['/tech/frontend'].children['/tech/frontend/react']);
  assert.strictEqual(Object.keys(result['/tech/frontend/react'].children).length, 0);
});

test('buildCategoryTree - スペースをハイフンに変換する（デフォルト）', () => {
  const allData = {
    'art/sample': {
      name: 'art/sample',
      category: ['Contemporary Art', 'Modern Painting']
    }
  };

  const config = {
    category: {
      url_case: 'lower'
    }
  };

  const result = buildCategoryTree(allData, config);

  assert.ok(result['/contemporary-art']);
  assert.ok(result['/contemporary-art/modern-painting']);
  assert.strictEqual(result['/contemporary art'], undefined);
});

test('buildCategoryTree - url_separator でスペースの置き換え文字を変更', () => {
  const allData = {
    'art/sample': {
      name: 'art/sample',
      category: ['Contemporary Art']
    }
  };

  const config = {
    category: {
      url_case: 'lower',
      url_separator: '_'
    }
  };

  const result = buildCategoryTree(allData, config);

  assert.ok(result['/contemporary_art']);
  assert.strictEqual(result['/contemporary-art'], undefined);
});

test('buildCategoryTree - url_prefix でURLにプレフィックスを追加', () => {
  const allData = {
    'book/sample': {
      name: 'book/sample',
      category: ['Art', 'Painting']
    }
  };

  const config = {
    category: {
      url_case: 'lower',
      url_prefix: '/books/category'
    }
  };

  const result = buildCategoryTree(allData, config);

  assert.ok(result['/books/category/art']);
  assert.ok(result['/books/category/art/painting']);
  assert.strictEqual(result['/art'], undefined);
});

test('buildCategoryTree - url_prefix とスペース変換を組み合わせ', () => {
  const allData = {
    'book/sample': {
      name: 'book/sample',
      category: ['Contemporary Art']
    }
  };

  const config = {
    category: {
      url_case: 'lower',
      url_prefix: '/wf/book-list',
      url_separator: '-'
    }
  };

  const result = buildCategoryTree(allData, config);

  assert.ok(result['/wf/book-list/contemporary-art']);
  assert.strictEqual(result['/contemporary-art'], undefined);
  assert.strictEqual(result['/wf/book-list/contemporary art'], undefined);
});

// ========================================
// index: false のページの扱い（issue #70）
// ========================================

test('buildCategoryTree - index: false のページだけが属するカテゴリーは作られない', () => {
  const allData = {
    'photo/listed': {
      name: 'photo/listed',
      index: true,
      category: ['Photography']
    },
    'photo/hidden': {
      name: 'photo/hidden',
      index: false,
      category: ['Photography', 'Contemporary Art']
    }
  };

  const result = buildCategoryTree(allData, {});

  assert.ok(result['/photography']);
  assert.strictEqual(result['/photography/contemporary-art'], undefined);
  assert.strictEqual(Object.keys(result['/photography'].children).length, 0);
});

test('buildCategoryTree - index: false のページはカテゴリーの pages に含まれない', () => {
  const allData = {
    'art/listed': {
      name: 'art/listed',
      index: true,
      category: ['Art']
    },
    'art/hidden': {
      name: 'art/hidden',
      index: false,
      category: ['Art']
    }
  };

  const result = buildCategoryTree(allData, {});

  assert.deepStrictEqual(result['/art'].pages, ['art/listed']);
});

test('getCategoryPages - index: false のページを返さない', () => {
  const data = {
    'art/listed': { name: 'art/listed', index: true, category: ['Art'] },
    'art/hidden': { name: 'art/hidden', index: false, category: ['Art'] }
  };

  const result = getCategoryPages(['Art'], data);

  assert.deepStrictEqual(result.map(page => page.name), ['art/listed']);
});

test('getCategoryPagesRecursive - index: false のページを返さない', () => {
  const data = {
    'art/listed': { name: 'art/listed', index: true, category: ['Art', 'Painting'] },
    'art/hidden': { name: 'art/hidden', index: false, category: ['Art', 'Painting'] }
  };

  const result = getCategoryPagesRecursive(['Art'], data);

  assert.deepStrictEqual(result.map(page => page.name), ['art/listed']);
});

// ========================================
// カテゴリー配列に使えない要素がある場合（Issue #72）
// ========================================

test('buildCategoryTree - 空文字だけのカテゴリーはカテゴリーなしとして扱う', () => {
  const allData = {
    'book/test': { name: 'book/test', category: [''] }
  };

  const result = buildCategoryTree(allData, { category: { url_prefix: '/book' } });

  assert.deepStrictEqual(result, {});
});

test('buildCategoryTree - 空白だけのカテゴリーはカテゴリーなしとして扱う', () => {
  const allData = {
    'book/test': { name: 'book/test', category: [' ', '\t'] }
  };

  const result = buildCategoryTree(allData, { category: { url_prefix: '/book' } });

  assert.deepStrictEqual(result, {});
});

test('buildCategoryTree - 途中の空文字は取り除いて残りをつなげる', () => {
  const allData = {
    'art/sample': { name: 'art/sample', category: ['Art', '', 'Painting'] }
  };

  const result = buildCategoryTree(allData, {});

  assert.deepStrictEqual(Object.keys(result), ['/art', '/art/painting']);
  assert.deepStrictEqual(result['/art/painting'].path, ['Art', 'Painting']);
  assert.deepStrictEqual(result['/art/painting'].pages, ['art/sample']);
  assert.deepStrictEqual(Object.keys(result['/art'].children), ['/art/painting']);
});

test('buildCategoryTree - 先頭の空文字は取り除く', () => {
  const allData = {
    'art/sample': { name: 'art/sample', category: ['', 'Art'] }
  };

  const result = buildCategoryTree(allData, {});

  assert.deepStrictEqual(Object.keys(result), ['/art']);
  assert.deepStrictEqual(result['/art'].path, ['Art']);
});

test('buildCategoryTree - max_depth は空要素を取り除いた後に適用する', () => {
  const allData = {
    'art/sample': { name: 'art/sample', category: ['', 'Art', 'Painting', 'Oil'] }
  };

  const result = buildCategoryTree(allData, { category: { max_depth: 2 } });

  assert.deepStrictEqual(Object.keys(result), ['/art', '/art/painting']);
});

test('buildCategoryTree - 数値のカテゴリーは文字列に直して使う', () => {
  const allData = {
    'diary/sample': { name: 'diary/sample', category: [2024, 'Summer'] }
  };

  const result = buildCategoryTree(allData, {});

  assert.deepStrictEqual(Object.keys(result), ['/2024', '/2024/summer']);
  assert.strictEqual(result['/2024'].title, '2024');
  assert.deepStrictEqual(result['/2024/summer'].path, ['2024', 'Summer']);
});

test('buildCategoryTree - null・真偽値・オブジェクトの要素は取り除く', () => {
  const allData = {
    'art/sample': { name: 'art/sample', category: [null, 'Art', true, { a: 1 }, ['x']] },
    'art/none': { name: 'art/none', category: [null, false] }
  };

  const result = buildCategoryTree(allData, {});

  assert.deepStrictEqual(Object.keys(result), ['/art']);
  assert.deepStrictEqual(result['/art'].pages, ['art/sample']);
});

test('getCategoryPages - 空要素を取り除いたカテゴリーパスで一致を判定する', () => {
  const data = {
    'art/sample': { name: 'art/sample', category: ['Art', '', 'Painting'] },
    'art/empty': { name: 'art/empty', category: [''] }
  };

  assert.deepStrictEqual(
    getCategoryPages(['Art', 'Painting'], data).map(page => page.name),
    ['art/sample']
  );
  assert.deepStrictEqual(getCategoryPages([], data), []);
  assert.deepStrictEqual(getCategoryPages([''], data), []);
});

test('getCategoryPages - 数値のカテゴリーは文字列のカテゴリーパスと一致する', () => {
  const data = {
    'diary/sample': { name: 'diary/sample', category: [2024] }
  };

  assert.deepStrictEqual(
    getCategoryPages(['2024'], data).map(page => page.name),
    ['diary/sample']
  );
});

test('getCategoryPagesRecursive - 空要素を取り除いたカテゴリーパスで一致を判定する', () => {
  const data = {
    'art/sample': { name: 'art/sample', category: ['', 'Art', '', 'Painting'] },
    'art/empty': { name: 'art/empty', category: [''] }
  };

  assert.deepStrictEqual(
    getCategoryPagesRecursive(['Art'], data).map(page => page.name),
    ['art/sample']
  );
  assert.deepStrictEqual(
    getCategoryPagesRecursive(['Art', 'Painting'], data).map(page => page.name),
    ['art/sample']
  );
});

test('getCategoryPagesRecursive - 使える要素が残らない引数では何も返さない', () => {
  const data = {
    'art/sample': { name: 'art/sample', category: ['Art'] },
    'tech/sample': { name: 'tech/sample', category: ['Tech', 'Web'] }
  };

  assert.deepStrictEqual(getCategoryPagesRecursive([''], data), []);
  assert.deepStrictEqual(getCategoryPagesRecursive([' '], data), []);
  assert.deepStrictEqual(getCategoryPagesRecursive([null], data), []);
});

test('getCategoryPagesRecursive - 空配列の引数では全カテゴリーのページを返す', () => {
  const data = {
    'art/sample': { name: 'art/sample', category: ['Art'] },
    'tech/sample': { name: 'tech/sample', category: ['Tech', 'Web'] },
    'none': { name: 'none' }
  };

  assert.deepStrictEqual(
    getCategoryPagesRecursive([], data).map(page => page.name),
    ['art/sample', 'tech/sample']
  );
});

test('normalizeCategoryPath - カテゴリー名として使える要素だけに整える', () => {
  assert.deepStrictEqual(normalizeCategoryPath(['Art', '', 2024, null, 'Painting']), ['Art', '2024', 'Painting']);
  assert.deepStrictEqual(normalizeCategoryPath('Art'), []);
});

test('categorySystemsOf - categories があればそれを、無ければ category を1つのカテゴリーシステムとして返す', () => {
  const books = { name: 'books', path_filter: 'book/' };
  const single = { template: 'category.html' };
  assert.deepStrictEqual(categorySystemsOf({ categories: [books], category: single }), [books]);
  assert.deepStrictEqual(categorySystemsOf({ category: single }), [single]);
  assert.deepStrictEqual(categorySystemsOf({}), []);
});

test('isInCategorySystem - path_filter がページ名の先頭に合うページだけが対象範囲に入る', () => {
  assert.strictEqual(isInCategorySystem('book/after-rain', { path_filter: 'book/' }), true);
  assert.strictEqual(isInCategorySystem('article/news', { path_filter: 'book/' }), false);
  assert.strictEqual(isInCategorySystem('article/news', {}), true);
});

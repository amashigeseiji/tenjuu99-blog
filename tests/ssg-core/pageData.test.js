import { test, describe, it } from 'node:test';
import assert from 'node:assert';
import makePageData, { parseFrontmatter } from '../../lib/pageData.js';

describe('フロントマター解析器は記事の文字列から frontmatter の値を取り出せる', () => {
  it('--- 区切りの frontmatter からフィールドの値を取り出せる', () => {
    const content = '---\ntitle: テスト記事\nog_image: /image/post/ogp.png\n---\n# 本文'
    const values = parseFrontmatter(content)
    assert.strictEqual(values.title, 'テスト記事')
    assert.strictEqual(values.og_image, '/image/post/ogp.png')
  })
  it('<!-- --> 区切りの frontmatter からもフィールドの値を取り出せる', () => {
    const content = '<!--\ntitle: テスト記事\nog_image: /image/post/ogp.png\n-->\n# 本文'
    const values = parseFrontmatter(content)
    assert.strictEqual(values.og_image, '/image/post/ogp.png')
  })
  it('frontmatter がない記事では空のオブジェクトを返す', () => {
    assert.deepStrictEqual(parseFrontmatter('# 本文だけの記事'), {})
  })
  it('デフォルト値や設定値を混ぜず、記事に書かれた値だけを返す', () => {
    const content = '---\ntitle: テスト記事\n---\n# 本文'
    const values = parseFrontmatter(content)
    assert.deepStrictEqual(Object.keys(values), ['title'])
  })
  it('config.キー名 の値は設定値を参照して解決される', () => {
    const content = '---\nsite_name: config.site_name\n---\n# 本文'
    const values = parseFrontmatter(content)
    assert.strictEqual(values.site_name, 'test')
  })
  it('config. に続く値がコードとして実行されない', () => {
    const globalKey = '__pwned_by_frontmatter__'
    const content = `---\nsite_name: config.site_name;globalThis.${globalKey}=true\n---\n# 本文`
    parseFrontmatter(content)
    assert.strictEqual(globalThis[globalKey], undefined)
  })
})

test('基本的なフロントマター解析', () => {
  const markdown = `<!--
title: テストページ
published: 2024-01-01
-->
# 本文

これはテストです。`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'テストページ');
  assert.strictEqual(result.published, '2024-01-01');
  assert.strictEqual(result.markdown.trim(), '# 本文\n\nこれはテストです。');
});

test('フロントマターなしのMarkdown', () => {
  const markdown = `# タイトル

本文のみ`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.markdown.trim(), '# タイトル\n\n本文のみ');
  assert.strictEqual(result.name, 'test'); // デフォルト値
});

test('JSON配列形式のフロントマター', () => {
  const markdown = `<!--
title: テスト
tags: ["javascript", "nodejs", "test"]
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'テスト');
  assert.deepStrictEqual(result.tags, ['javascript', 'nodejs', 'test']);
});

test('JSONオブジェクト形式のフロントマター', () => {
  const markdown = `<!--
title: テスト
author: {"name": "太郎", "email": "taro@example.com"}
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'テスト');
  assert.deepStrictEqual(result.author, { name: '太郎', email: 'taro@example.com' });
});

test('空のフロントマター', () => {
  const markdown = `<!--
-->
本文のみ`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.markdown.trim(), '本文のみ');
});

test('数値のフロントマター', () => {
  const markdown = `<!--
title: テスト
count: 42
price: 3.14
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'テスト');
  assert.strictEqual(result.count, 42);
  assert.strictEqual(result.price, 3.14);
});

test('真偽値のフロントマター', () => {
  const markdown = `<!--
title: テスト
published: true
draft: false
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'テスト');
  assert.strictEqual(result.published, true);
  assert.strictEqual(result.draft, false);
});

test('コロンを含む値', () => {
  const markdown = `<!--
title: テスト
url: /test
time: 12:30:45
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'テスト');
  assert.strictEqual(result.url, '/test');
  assert.strictEqual(result.time, '12:30:45');
});

test('引用符で囲まれた値', () => {
  const markdown = `<!--
title: "引用符付きタイトル"
description: "説明文"
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, '引用符付きタイトル');
  assert.strictEqual(result.description, '説明文');
});

test('空白を含むキーと値', () => {
  const markdown = `<!--
title:    スペース多め
tags: ["tag1", "tag2"]
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'スペース多め');
  assert.deepStrictEqual(result.tags, ['tag1', 'tag2']);
});

test('ネストしたJSONオブジェクト', () => {
  const markdown = `<!--
title: テスト
meta: {"og": {"title": "OGタイトル", "image": "og.png"}}
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'テスト');
  assert.deepStrictEqual(result.meta, {
    og: {
      title: 'OGタイトル',
      image: 'og.png'
    }
  });
});

test('本文が空の場合', () => {
  const markdown = `<!--
title: タイトルのみ
-->`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'タイトルのみ');
  assert.strictEqual(result.markdown.trim(), '');
});

test('--- 形式のフロントマター（基本）', () => {
  const markdown = `---
title: ハイフン形式
published: 2024-01-01
---
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'ハイフン形式');
  assert.strictEqual(result.published, '2024-01-01');
  assert.strictEqual(result.markdown.trim(), '本文');
});

test('--- 形式でJSON配列', () => {
  const markdown = `---
title: テスト
tags: ["tag1", "tag2", "tag3"]
categories: ["programming", "nodejs"]
---
# 本文

コンテンツ`;

  const result = makePageData('article.md', markdown);

  assert.strictEqual(result.title, 'テスト');
  assert.deepStrictEqual(result.tags, ['tag1', 'tag2', 'tag3']);
  assert.deepStrictEqual(result.categories, ['programming', 'nodejs']);
  assert.strictEqual(result.markdown.trim(), '# 本文\n\nコンテンツ');
});

test('--- 形式でJSONオブジェクト', () => {
  const markdown = `---
title: ブログ記事
author: {"name": "太郎", "email": "taro@example.com"}
meta: {"description": "メタ説明", "keywords": ["js", "node"]}
---
記事本文`;

  const result = makePageData('blog.md', markdown);

  assert.strictEqual(result.title, 'ブログ記事');
  assert.deepStrictEqual(result.author, { name: '太郎', email: 'taro@example.com' });
  assert.deepStrictEqual(result.meta, { description: 'メタ説明', keywords: ['js', 'node'] });
});

test('--- 形式で複数の型が混在', () => {
  const markdown = `---
title: 混在テスト
published: 2024-03-15
draft: false
priority: 10
tags: ["javascript", "testing"]
---
本文内容`;

  const result = makePageData('mixed.md', markdown);

  assert.strictEqual(result.title, '混在テスト');
  assert.strictEqual(result.published, '2024-03-15');
  assert.strictEqual(result.draft, false);
  assert.strictEqual(result.priority, 10);
  assert.deepStrictEqual(result.tags, ['javascript', 'testing']);
});

test('--- 形式で引用符付き文字列', () => {
  const markdown = `---
title: "引用符: 付きタイトル"
description: "これは説明文です"
url: /articles/test
---
本文`;

  const result = makePageData('quoted.md', markdown);

  assert.strictEqual(result.title, '引用符: 付きタイトル');
  assert.strictEqual(result.description, 'これは説明文です');
  assert.strictEqual(result.url, '/articles/test');
});

test('YAMLリスト形式の配列（クォートなし）', () => {
  const markdown = `<!--
title: テスト
tags:
  - javascript
  - nodejs
  - testing
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'テスト');
  assert.deepStrictEqual(result.tags, ['javascript', 'nodejs', 'testing']);
});

test('YAMLリスト形式の配列（ダブルクォートあり）', () => {
  const markdown = `<!--
title: テスト
tags:
  - "hello world"
  - "foo bar"
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.deepStrictEqual(result.tags, ['hello world', 'foo bar']);
});

test('YAMLリスト形式の配列（シングルクォートあり）', () => {
  const markdown = `<!--
title: テスト
tags:
  - 'foo'
  - 'bar'
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.deepStrictEqual(result.tags, ['foo', 'bar']);
});

test('YAMLリスト形式の配列が最後のキー', () => {
  const markdown = `<!--
title: テスト
tags:
  - last-item
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'テスト');
  assert.deepStrictEqual(result.tags, ['last-item']);
});

test('YAMLリスト形式の配列が複数', () => {
  const markdown = `<!--
title: テスト
tags:
  - javascript
  - nodejs
categories:
  - tech
  - web
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.deepStrictEqual(result.tags, ['javascript', 'nodejs']);
  assert.deepStrictEqual(result.categories, ['tech', 'web']);
});

test('YAMLリスト形式の配列（--- 形式）', () => {
  const markdown = `---
title: テスト
tags:
  - item1
  - item2
  - item3
---
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'テスト');
  assert.deepStrictEqual(result.tags, ['item1', 'item2', 'item3']);
});

test('YAMLリスト形式の配列（数値・真偽値）', () => {
  const markdown = `<!--
title: テスト
numbers:
  - 1
  - 2
  - 3
flags:
  - true
  - false
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.deepStrictEqual(result.numbers, [1, 2, 3]);
  assert.deepStrictEqual(result.flags, [true, false]);
});

test('url に末尾スラッシュを指定すると __output が index.html になる', () => {
  const markdown = `<!--
title: リスト
url: /book/
-->
本文`;

  const result = makePageData('book.md', markdown);

  assert.strictEqual(result.url, '/book/');
  assert.strictEqual(result.__output, '/book/index.html');
});

test('url に末尾スラッシュなしの場合は .html になる', () => {
  const markdown = `<!--
title: 記事
url: /book/foo
-->
本文`;

  const result = makePageData('foo.md', markdown);

  assert.strictEqual(result.url, '/book/foo');
  assert.strictEqual(result.__output, '/book/foo.html');
});

test('YAMLリスト形式の配列とその他のキーが混在', () => {
  const markdown = `<!--
title: テスト
published: 2024-01-01
tags:
  - javascript
  - testing
draft: false
-->
本文`;

  const result = makePageData('test.md', markdown);

  assert.strictEqual(result.title, 'テスト');
  assert.strictEqual(result.published, '2024-01-01');
  assert.deepStrictEqual(result.tags, ['javascript', 'testing']);
  assert.strictEqual(result.draft, false);
});

describe('フロントマターの終了区切りは行頭にあるものだけを認識する', () => {
  it('--- 形式で値の途中に --- があっても、そこでフロントマターが終わらない', () => {
    const markdown = '---\ntitle: A --- B\npublished: 2024-01-01\n---\nbody'

    const result = makePageData('test.md', markdown)

    assert.strictEqual(result.title, 'A --- B')
    assert.strictEqual(result.published, '2024-01-01')
    assert.strictEqual(result.markdown, '\nbody')
    assert.strictEqual(result.markdown_not_parsed, '\nbody')
  })

  it('<!-- 形式で値の途中に --> があっても、そこでフロントマターが終わらない', () => {
    const markdown = '<!--\ntitle: a --> b\npublished: 2024-01-01\n-->\nbody'

    const result = makePageData('test.md', markdown)

    assert.strictEqual(result.title, 'a --> b')
    assert.strictEqual(result.published, '2024-01-01')
    assert.strictEqual(result.markdown, '\nbody')
  })

  it('--- で始めたフロントマターは行頭の --> では終わらない', () => {
    const markdown = '---\ntitle: A\n-->\npublished: 2024-01-01\n---\nbody'

    const result = makePageData('test.md', markdown)

    assert.strictEqual(result.published, '2024-01-01')
    assert.strictEqual(result.markdown, '\nbody')
  })

  it('<!-- で始めたフロントマターは行頭の --- では終わらない', () => {
    const markdown = '<!--\ntitle: A\n---\npublished: 2024-01-01\n-->\nbody'

    const result = makePageData('test.md', markdown)

    assert.strictEqual(result.published, '2024-01-01')
    assert.strictEqual(result.markdown, '\nbody')
  })

  it('parseFrontmatter も値の途中の --- で終わらない', () => {
    const values = parseFrontmatter('---\ntitle: A --- B\npublished: 2024-01-01\n---\nbody')

    assert.strictEqual(values.title, 'A --- B')
    assert.strictEqual(values.published, '2024-01-01')
  })

  it('空のフロントマターを認識できる', () => {
    const result = makePageData('test.md', '---\n---\nbody')

    assert.strictEqual(result.title, 'test')
    assert.strictEqual(result.markdown, '\nbody')
  })

  it('行頭の終了区切りがなければフロントマターとして扱わず、本文を変えない', () => {
    const markdown = '---\ntitle: A --- B\nbody'

    const result = makePageData('test.md', markdown)

    assert.strictEqual(result.title, 'test')
    assert.strictEqual(result.markdown, markdown)
  })

  it('CRLF 改行でも行頭の終了区切りを認識できる', () => {
    const result = makePageData('test.md', '---\r\ntitle: A --- B\r\n---\r\nbody')

    assert.strictEqual(result.title, 'A --- B')
    assert.strictEqual(result.markdown, '\r\nbody')
  })
})

describe('ファイル先頭の BOM や空行を読み飛ばしてフロントマターを認識する', () => {
  it('先頭に BOM があってもフロントマターを認識し、本文に BOM を残さない', () => {
    const result = makePageData('test.md', '\uFEFF---\ntitle: BOMつき\n---\nbody')

    assert.strictEqual(result.title, 'BOMつき')
    assert.strictEqual(result.markdown, '\nbody')
    assert.strictEqual(result.markdown_not_parsed, '\nbody')
  })

  it('先頭に空行があってもフロントマターを認識し、本文に先頭の空行を残さない', () => {
    const result = makePageData('test.md', '\n\n---\ntitle: 空行つき\n---\nbody')

    assert.strictEqual(result.title, '空行つき')
    assert.strictEqual(result.markdown, '\nbody')
  })

  it('先頭に空白だけの行があってもフロントマターを認識する', () => {
    const result = makePageData('test.md', '  \n\t\n<!--\ntitle: 空白行つき\n-->\nbody')

    assert.strictEqual(result.title, '空白行つき')
    assert.strictEqual(result.markdown, '\nbody')
  })

  it('BOM と CRLF の空行が続いていてもフロントマターを認識する', () => {
    const result = makePageData('test.md', '\uFEFF\r\n\r\n---\r\ntitle: CRLF\r\n---\r\nbody')

    assert.strictEqual(result.title, 'CRLF')
    assert.strictEqual(result.markdown, '\r\nbody')
  })

  it('parseFrontmatter も先頭の BOM と空行を読み飛ばす', () => {
    const values = parseFrontmatter('\uFEFF\n---\ntitle: テスト記事\n---\n# 本文')

    assert.deepStrictEqual(values, { title: 'テスト記事' })
  })

  it('開始区切りの前に空白がある行はフロントマターの開始として扱わない', () => {
    const markdown = '\n  ---\ntitle: A\n---\nbody'

    const result = makePageData('test.md', markdown)

    assert.strictEqual(result.title, 'test')
    assert.strictEqual(result.markdown, markdown)
  })

  it('フロントマターがない記事の本文は BOM や先頭の空行を含めて変えない', () => {
    const markdown = '\uFEFF\n\n# 見出し\n本文'

    const result = makePageData('test.md', markdown)

    assert.strictEqual(result.title, 'test')
    assert.strictEqual(result.markdown, markdown)
    assert.strictEqual(result.markdown_not_parsed, markdown)
  })
})

describe('開始行ですでに閉じている <!-- --> コメントは、フロントマターの開始にならない', () => {
  it('後ろに行頭の --> があっても、そこまでを本文から取り除かない', () => {
    const markdown = '<!-- title: x -->\n# Body\n<!-- another comment\n-->\nTail'

    const result = makePageData('test.md', markdown)

    assert.strictEqual(result.markdown, markdown)
    assert.strictEqual(result.title, 'test')
    assert.deepStrictEqual(parseFrontmatter(markdown), {})
  })
  it('開始行で閉じていない <!-- --> 形式は、今までどおりフロントマターとして読める', () => {
    const result = makePageData('test.md', '<!--\ntitle: x\n-->\n本文')

    assert.strictEqual(result.title, 'x')
    assert.strictEqual(result.markdown, '\n本文')
  })
  it('2行目以降の値に --> があっても、フロントマターとして読める', () => {
    const result = makePageData('test.md', '<!--\ntitle: a --> b\n-->\n本文')

    assert.strictEqual(result.title, 'a --> b')
  })
})

describe('url は、フロントマターの書き方によらず文字列に揃う', () => {
  it('url に数値を書いても例外にならず、文字列として扱われる', () => {
    const result = makePageData('test.md', '---\nurl: 123\n---\n本文')
    assert.strictEqual(typeof result.url, 'string')
    assert.ok(result.url.endsWith('123'))
    assert.ok(result.__output.endsWith('123.html'))
  })
  it('url に null を書くとデフォルトの url になる', () => {
    const result = makePageData('test.md', '---\nurl: null\n---\n本文')
    assert.strictEqual(result.url, '/test')
    assert.strictEqual(result.__output, '/test.html')
  })
  it('url に配列・オブジェクトを書いても例外にならず、デフォルトの url になる', () => {
    assert.strictEqual(makePageData('test.md', '---\nurl: ["a"]\n---\n本文').url, '/test')
    assert.strictEqual(makePageData('test.md', '---\nurl: {"a": 1}\n---\n本文').url, '/test')
  })
  it('url 以外のフィールドは、書いたとおりの型のまま残る', () => {
    const result = makePageData('test.md', '---\ntitle: 2024\ntemplate: false\npreview: "false"\n---\n本文')
    assert.strictEqual(result.title, 2024)
    assert.strictEqual(result.template, false)
    assert.strictEqual(result.preview, 'false')
  })
  it('フロントマターがない記事の結果は変わらない', () => {
    const result = makePageData('test.md', '本文')
    assert.strictEqual(result.title, 'test')
    assert.strictEqual(result.url, '/test')
    assert.strictEqual(result.preview, false)
    assert.strictEqual(result.__output, '/test.html')
    assert.strictEqual(result.full_url, 'http://localhost:8000/test')
  })
})

describe('url を先頭スラッシュなしで書いても、url・full_url・__output が壊れない', () => {
  it('先頭スラッシュのない url には先頭に / が補われる', () => {
    const result = makePageData('test.md', '---\nurl: foo\n---\n本文')
    assert.strictEqual(result.url, '/foo')
    assert.strictEqual(result.full_url, 'http://localhost:8000/foo')
    assert.strictEqual(result.__output, '/foo.html')
  })
  it('先頭スラッシュのない url が末尾スラッシュつきなら index.html に出力される', () => {
    const result = makePageData('test.md', '---\nurl: book/\n---\n本文')
    assert.strictEqual(result.url, '/book/')
    assert.strictEqual(result.__output, '/book/index.html')
  })
  it('数値で書いた url にも先頭に / が補われる', () => {
    const result = makePageData('test.md', '---\nurl: 123\n---\n本文')
    assert.strictEqual(result.url, '/123')
    assert.strictEqual(result.__output, '/123.html')
  })
  it('プレビューでは、/ を補った url の前に /preview が付く', () => {
    const result = makePageData('test.md', '---\nurl: foo\npreview: true\n---\n本文')
    assert.strictEqual(result.url, '/preview/foo')
    assert.strictEqual(result.__output, '/preview/foo.html')
  })
  it('先頭スラッシュのある url は変わらない', () => {
    const result = makePageData('test.md', '---\nurl: /foo/bar\n---\n本文')
    assert.strictEqual(result.url, '/foo/bar')
  })
  it('空文字の url は例外にならず、デフォルトの url になる', () => {
    const result = makePageData('test.md', '---\nurl:\n---\n本文')
    assert.strictEqual(result.url, '/test')
    assert.strictEqual(result.full_url, 'http://localhost:8000/test')
    assert.strictEqual(result.__output, '/test.html')
  })
})

describe('パスにドットがあっても、name と __filetype は最後のドットで切り分けられる', () => {
  it('ディレクトリ名にドットがあっても、name はパス全体（拡張子なし）になる', () => {
    const result = makePageData('v1.2/notes.md', '本文')
    assert.strictEqual(result.name, 'v1.2/notes')
    assert.strictEqual(result.__filetype, 'md')
    assert.strictEqual(result.url, '/v1.2/notes')
    assert.strictEqual(result.__output, '/v1.2/notes.html')
  })
  it('ファイル名に複数のドットがあっても、最後のドットより後ろだけが拡張子になる', () => {
    const result = makePageData('foo.bar.md', '---\ntitle: テスト\n---\n本文')
    assert.strictEqual(result.name, 'foo.bar')
    assert.strictEqual(result.__filetype, 'md')
    assert.strictEqual(result.url, '/foo.bar')
    assert.strictEqual(result.__output, '/foo.bar.html')
  })
  it('ドットが1つだけのファイル名の結果は変わらない', () => {
    const result = makePageData('post/1.md', '本文')
    assert.strictEqual(result.name, 'post/1')
    assert.strictEqual(result.__filetype, 'md')
  })
  it('ドットのないファイル名では、name はファイル名そのまま、__filetype は undefined のまま', () => {
    const result = makePageData('readme', '本文')
    assert.strictEqual(result.name, 'readme')
    assert.strictEqual(result.__filetype, undefined)
  })
  it('ディレクトリ名にだけドットがあるときは、ドットのないファイル名として扱う', () => {
    const result = makePageData('v1.2/readme', '本文')
    assert.strictEqual(result.name, 'v1.2/readme')
    assert.strictEqual(result.__filetype, undefined)
  })
})

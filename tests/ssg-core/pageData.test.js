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

describe('ダブルクォートの文字列は、1行で完結する値と複数行の値を読み分けられる', () => {
  /**
   * フロントマターの中身だけを渡して値を取り出す
   * @param {string} body - 区切りを除いたフロントマターの中身
   * @returns {Object<string, unknown>} フィールドの値
   */
  const values = (body) => parseFrontmatter(`---\n${body}\n---\n# 本文`)

  it('\\" を含む1行の値は、後続のキーを飲み込まない', () => {
    const result = values('title: "\\"Hello\\" world"\ntags: ["a"]\nurl: /x')
    assert.strictEqual(result.title, '"Hello" world')
    assert.deepStrictEqual(result.tags, ['a'])
    assert.strictEqual(result.url, '/x')
  })
  it('閉じクォートの後ろに文字が続く値は、その行だけの文字列になる', () => {
    const result = values('title: "foo" bar\nurl: /x\nsummary: "s"')
    assert.strictEqual(result.title, '"foo" bar')
    assert.strictEqual(result.url, '/x')
    assert.strictEqual(result.summary, 's')
  })
  it('閉じ忘れた値は最初の1行だけを残し、後続のキーを失わない', () => {
    const result = values('description: "abc\ntitle: T\ntags: ["a"]')
    assert.strictEqual(result.description, '"abc')
    assert.strictEqual(result.title, 'T')
    assert.deepStrictEqual(result.tags, ['a'])
  })
  it('複数行の値は改行を保った文字列になる', () => {
    const result = values('description: "これは\n複数行にわたる\n説明文です"\ntitle: T')
    assert.strictEqual(result.description, 'これは\n複数行にわたる\n説明文です')
    assert.strictEqual(result.title, 'T')
  })
  it('複数行の値でも、エスケープは1行の値と同じく解釈される', () => {
    const result = values('description: "a\\tb\nc \\"d\\""\ntitle: T')
    assert.strictEqual(result.description, 'a\tb\nc "d"')
    assert.strictEqual(result.title, 'T')
  })
  it('行末が \\" の行では複数行の値は終わらない', () => {
    const result = values('description: "a\nb \\"\nc"\ntitle: T')
    assert.strictEqual(result.description, 'a\nb "\nc')
    assert.strictEqual(result.title, 'T')
  })
  it('中にエスケープされていない " があっても、外側のクォートは外れる', () => {
    const result = values('description: "彼は\n"やあ" と言った\nおわり"\ntitle: T')
    assert.strictEqual(result.description, '彼は\n"やあ" と言った\nおわり')
    assert.strictEqual(result.title, 'T')
  })
  it('CRLF 改行の複数行の値も読める', () => {
    const result = parseFrontmatter('---\r\ndescription: "a\r\nb"\r\ntitle: T\r\n---\r\n# 本文')
    assert.strictEqual(result.description, 'a\nb')
    assert.strictEqual(result.title, 'T')
  })
})

describe('config. で始まる値は、設定のキーを指すときだけ設定値に置き換わる', () => {
  /**
   * フロントマターの中身だけを渡して値を取り出す
   * @param {string} body - 区切りを除いたフロントマターの中身
   * @returns {Object<string, unknown>} フィールドの値
   */
  const values = (body) => parseFrontmatter(`---\n${body}\n---\n# 本文`)

  it('config.<キー> に完全一致し、設定にそのキーがあれば置き換わる', () => {
    assert.strictEqual(values('site_name: config.site_name').site_name, 'test')
  })
  it('config. で始まるだけの文章は文字列のまま残る', () => {
    assert.strictEqual(values('title: config.jsの書き方').title, 'config.jsの書き方')
  })
  it('設定にないキーは文字列のまま残る', () => {
    assert.strictEqual(values('title: config.no_such_key_xyz').title, 'config.no_such_key_xyz')
  })
  it('ドットが2つ以上ある値は文字列のまま残る', () => {
    assert.strictEqual(values('title: config.site_name.length').title, 'config.site_name.length')
  })
  it('設定オブジェクト自身のプロパティでないキーは文字列のまま残る', () => {
    assert.strictEqual(values('title: config.constructor').title, 'config.constructor')
    assert.strictEqual(values('title: config.__proto__').title, 'config.__proto__')
  })
  it('config.<キー> の後ろにコードが続く値は、実行されず文字列のまま残る', () => {
    const globalKey = '__pwned_by_frontmatter_2__'
    const raw = `config.site_name;globalThis.${globalKey}=true`
    assert.strictEqual(values(`site_name: ${raw}`).site_name, raw)
    assert.strictEqual(globalThis[globalKey], undefined)
  })
})

describe('シングルクォートは、値の先頭と末尾の両方にあるときだけ1組外れる', () => {
  /**
   * フロントマターの中身だけを渡して値を取り出す
   * @param {string} body - 区切りを除いたフロントマターの中身
   * @returns {Object<string, unknown>} フィールドの値
   */
  const values = (body) => parseFrontmatter(`---\n${body}\n---\n# 本文`)
  const cases = [
    ["amash'i'ge", "amash'i'ge"],
    ["'amashige'", 'amashige'],
    ["'it's'", "it's"],
    ["'90s の音楽", "'90s の音楽"],
    ["90s の音楽'", "90s の音楽'"],
    ["'a' and 'b'", "a' and 'b"],
    ["'123'", '123'],
    ["'true'", 'true'],
    ["''", ''],
    ["'", "'"],
  ]

  for (const [written, expected] of cases) {
    it(`通常の値 ${written} は ${JSON.stringify(expected)} になる`, () => {
      const result = values(`title: ${written}\nurl: /x`)
      assert.strictEqual(result.title, expected)
      assert.strictEqual(result.url, '/x')
    })
    it(`リスト項目 ${written} は ${JSON.stringify(expected)} になる`, () => {
      const result = values(`tags:\n  - ${written}\n  - last\nurl: /x`)
      assert.deepStrictEqual(result.tags, [expected, 'last'])
      assert.strictEqual(result.url, '/x')
    })
  }
  it('シングルクォートで始まる値は複数行の開始にならない', () => {
    const result = values("description: 'abc\ntitle: T'\nurl: /x")
    assert.strictEqual(result.description, "'abc")
    assert.strictEqual(result.title, "T'")
    assert.strictEqual(result.url, '/x')
  })
  it('シングルクォートで囲んだ config.<キー> は設定値に置き換わらない', () => {
    assert.strictEqual(values("title: 'config.site_name'").title, 'config.site_name')
  })
})

describe('YAML リストは、インデントなしの項目や項目の間の空行があっても読める', () => {
  /**
   * フロントマターの中身だけを渡して値を取り出す
   * @param {string} body - 区切りを除いたフロントマターの中身
   * @returns {Object<string, unknown>} フィールドの値
   */
  const values = (body) => parseFrontmatter(`---\n${body}\n---\n# 本文`)

  it('インデントなしの項目を読める', () => {
    const result = values('tags:\n- a\n- b\ntitle: T')
    assert.deepStrictEqual(result.tags, ['a', 'b'])
    assert.strictEqual(result.title, 'T')
  })
  it('項目の間の空行でリストは終わらない', () => {
    const result = values('tags:\n  - a\n\n  - b\n   \n  - c\ntitle: T')
    assert.deepStrictEqual(result.tags, ['a', 'b', 'c'])
    assert.strictEqual(result.title, 'T')
  })
  it('キーの行と最初の項目の間に空行があっても読める', () => {
    const result = values('tags:\n\n- a\n- b\ntitle: T')
    assert.deepStrictEqual(result.tags, ['a', 'b'])
    assert.strictEqual(result.title, 'T')
  })
  it('リストの後に空行を挟んで通常のキーが続いても読める', () => {
    const result = values('tags:\n- a\n\ntitle: T\nurl: /x')
    assert.deepStrictEqual(result.tags, ['a'])
    assert.strictEqual(result.title, 'T')
    assert.strictEqual(result.url, '/x')
  })
  it('リストが最後のキーで、後ろに空行があっても読める', () => {
    assert.deepStrictEqual(values('title: T\ntags:\n- a\n- b\n').tags, ['a', 'b'])
  })
  it('値が空で、後ろに項目が続かないキーは空文字のまま', () => {
    const result = values('summary:\n\ntitle: T')
    assert.strictEqual(result.summary, '')
    assert.strictEqual(result.title, 'T')
  })
  it('CRLF 改行のリストも読める', () => {
    const result = parseFrontmatter('---\r\ntags:\r\n- a\r\n\r\n- b\r\ntitle: T\r\n---\r\n# 本文')
    assert.deepStrictEqual(result.tags, ['a', 'b'])
    assert.strictEqual(result.title, 'T')
  })
})

describe('複数行に分けて書いた JSON の配列・オブジェクトを読める', () => {
  /**
   * フロントマターの中身だけを渡して値を取り出す
   * @param {string} body - 区切りを除いたフロントマターの中身
   * @returns {Object<string, unknown>} フィールドの値
   */
  const values = (body) => parseFrontmatter(`---\n${body}\n---\n# 本文`)

  it('複数行の配列を読める', () => {
    const result = values('tags: [\n  "a",\n  "b"\n]\ntitle: T')
    assert.deepStrictEqual(result.tags, ['a', 'b'])
    assert.strictEqual(result.title, 'T')
  })
  it('複数行のオブジェクトを読める', () => {
    const result = values('meta: {\n  "author": "名前",\n  "nested": {"year": 2024}\n}\ntitle: T')
    assert.deepStrictEqual(result.meta, { author: '名前', nested: { year: 2024 } })
    assert.strictEqual(result.title, 'T')
  })
  it('最初の行に要素がある配列も読める', () => {
    const result = values('tags: ["a",\n  "b"]\ntitle: T')
    assert.deepStrictEqual(result.tags, ['a', 'b'])
    assert.strictEqual(result.title, 'T')
  })
  it('閉じ忘れた配列は最初の1行を文字列として残し、次のキーから通常どおり読む', () => {
    const result = values('tags: [\n  "a",\n  "b"\ntitle: T\nurl: /x')
    assert.strictEqual(result.tags, '[')
    assert.strictEqual(result.title, 'T')
    assert.strictEqual(result.url, '/x')
  })
  it('閉じられないまま末尾に達した配列は最初の1行を文字列として残す', () => {
    const result = values('title: T\ntags: [\n  "a",')
    assert.strictEqual(result.tags, '[')
    assert.strictEqual(result.title, 'T')
  })
  it('[ で始まるだけの1行の値は文字列のまま', () => {
    const result = values('title: [告知] 新刊のお知らせ\nurl: /x')
    assert.strictEqual(result.title, '[告知] 新刊のお知らせ')
    assert.strictEqual(result.url, '/x')
  })
  it('{ で始まるだけの1行の値は文字列のまま', () => {
    const result = values('title: {仮} タイトル\nurl: /x')
    assert.strictEqual(result.title, '{仮} タイトル')
    assert.strictEqual(result.url, '/x')
  })
  it('CRLF 改行の複数行の配列も読める', () => {
    const result = parseFrontmatter('---\r\ntags: [\r\n  "a",\r\n  "b"\r\n]\r\ntitle: T\r\n---\r\n# 本文')
    assert.deepStrictEqual(result.tags, ['a', 'b'])
    assert.strictEqual(result.title, 'T')
  })
})

describe('複数行文字列は、行末がバックスラッシュでも改行を保つ', () => {
  it('行末のバックスラッシュと改行は、バックスラッシュと改行のまま残る', () => {
    const result = parseFrontmatter('---\ndescription: "a\\\nb"\ntitle: T\n---\n# 本文')

    assert.strictEqual(result.description, 'a\\\nb')
    assert.strictEqual(result.title, 'T')
  })
  it('行の途中のエスケープは、今までどおり解釈される', () => {
    const result = parseFrontmatter('---\ndescription: "a\\tb\nc \\"d\\""\n---\n# 本文')

    assert.strictEqual(result.description, 'a\tb\nc "d"')
  })
  it('行末が \\\\（エスケープされたバックスラッシュ）なら、バックスラッシュ1つと改行になる', () => {
    const result = parseFrontmatter('---\ndescription: "a\\\\\nb"\n---\n# 本文')

    assert.strictEqual(result.description, 'a\\\nb')
  })
})

describe('複数行文字列は、CRLF で書いても LF で書いたときと同じ値になる', () => {
  it('3行以上の値でも、途中の改行に CR が残らない', () => {
    const crlf = parseFrontmatter('---\r\ndescription: "a\r\nb\r\nc"\r\ntitle: T\r\n---\r\n# 本文')
    const lf = parseFrontmatter('---\ndescription: "a\nb\nc"\ntitle: T\n---\n# 本文')

    assert.strictEqual(crlf.description, 'a\nb\nc')
    assert.strictEqual(crlf.description, lf.description)
    assert.strictEqual(crlf.title, 'T')
  })
  it('JSON として読めず外側のクォートだけ外す場合も、CR が残らない', () => {
    const result = parseFrontmatter('---\r\ndescription: "a\\qx\r\nb\r\nc"\r\n---\r\n# 本文')

    assert.strictEqual(result.description, 'a\\qx\nb\nc')
  })
})

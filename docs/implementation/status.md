# 制約と実装状況

## UX/DX契約への対応

[契約をテストするためのUX/DX](../guides/testing-contracts.md)に沿って、pureでは入力と結果を、effectfulでは環境が提供する状態や操作も検証します。任意のメソッドやimportを差し替えるAPIは提供しません。

## 外部環境と観測の範囲

外部サービスの障害や時刻などの条件は利用者が[環境](../reference/api-mock.md)で用意します。実資源の効果（real-effect）、代替環境の効果（substitute-effect）、要求の記録（call-record）を区別します。どの境界を観測したかは環境側の申告です。利用者のコードが内部実装を変更していないことまで検証しません。

## 現在の成果物

このリポジトリには公開契約を記述したドキュメントと、Node.js・Bun・Deno向けの実装があります。

| 対象 | 状態 |
|---|---|
| ビルダー・プラグイン向けblueprint・実行のAPI仕様 | 文書化済み |
| 公開APIの型 | `src/index.ts` から公開し、`dist/` に型定義を生成。`docs/spec/hanamaru.d.ts` は公開APIを再export |
| 入門・グループ・middleware・each・実行設定のサンプルと型の負例 | `tsc -p docs/spec/tsconfig.json` で検証可能 |
| ビルダー・ランナー・CLIの実装 | `src/` のTypeScript実装を `strict` で型検査。`npm test` がunit・e2e・文書サンプルの3層で実行を検証 |
| 名前付きで読むファイルを選ぶproject | [機能の契約](../guides/projects.md)と[利用例](../guides/project-use-cases.md)を文書化。`projects`・`--project` を実装し、型とe2eで検証 |
| 登録ベースのCLI収集 | [登録の契約](../guides/registration.md)を文書化。`registerTest` と登録収集を実装し、型とe2eで検証 |
| 必要なテストだけで共有環境を準備するresource | [resource](../concepts/resources.md)の`perRun` / `perWorker`、依存順の準備と逆順の解放を実装し、型とe2eで検証 |
| npmパッケージのインストールと実行 | ローカルtarballのインストール・型解決・CLI起動を確認。公開npmレジストリへの配布は未検証 |
| 環境の後始末、middleware、失敗集約等の実行時保証 | 実行テストで主な経路を検証。全ての入力・環境は未検証 |

`npm run typecheck` は内部実装と公開APIの型契約・サンプルを検査します。型検証と実行テストは別々に実施します。`npm run check` は型・lint・format・実行・文書を検証し、`vp pack` で配布物をビルドします。`npm run build` でもビルドできます。

## 対応する環境

初版の対応目標はNode.js 22.18以上、TypeScript 5.8以上。
CLIは内蔵の変換器でTypeScriptを実行します。NodeでTypeScriptを直接実行する場合は、22.18で既定有効になったtype strippingの構文制約に従います。
[Nodeの公式説明](https://nodejs.org/docs/latest-v22.x/api/typescript.html)、[TypeScript 5.8](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-8.html)を参照。

Bun 1.3以上での実行も対応目標とする。Nodeと同じblueprint・実行セマンティクスを使う。
Deno 2.9.2以上も対象とし、同じ公開API・blueprint・実行セマンティクスを使います。
Node.js 22.18・24、Bun 1.3.5、Deno 2.9.2で、インストールした配布物のAPIとCLIを検証しています。全ての入力・周辺環境での同等性まで保証するものではありません。

## TypeScriptの実行

CLIは内蔵のViteでTypeScriptを変換して実行します。必要な変換設定・プラグインは
[hanamaru configのvite](../reference/cli.md#viteの設定)で指定できます。型チェックは行いません。
[Nodeの構文制約](https://nodejs.org/docs/latest-v22.x/api/typescript.html#typescript-features)に従います。

`erasableSyntaxOnly` だけで全てのランタイム差を防げるとはしない。
対象ランタイムでの実行確認も必要になる。

## importと設定

入門例では `.ts` 拡張子と `import type` を使います。CLIからTypeScriptのテストを実行するために、利用者プロジェクトの `type` をmoduleへ変更する必要はありません。型チェックの設定例はtsc向けで、CLIの必須設定ではありません。
Nodeはtsconfigのpathsによる解決を行わない。
CLIはViteの解決処理を使い、`.js` から `.ts`、拡張子省略、tsconfigの `paths` に対応します。
BunとDenoでも、同じimportが同じ対象を読むことを受入条件にする。
JSテストの同じtsconfig内のpathsも解決します。複雑なtsconfig継承は未検証です。
[Node単体の型importとpathsの制約](https://nodejs.org/docs/latest-v22.x/api/typescript.html)と、hanamaru側で実装する互換性を区別する。

Nodeはnode_modules内のTypeScript実行も制限するため、配布パッケージはJavaScriptと型定義を含む形を想定する。
テスト側のソースはプロジェクト内に置く。

## blueprintの性質

TestBlueprintには実行に必要な関数や参照を保持する。JSONで往復可能とは限らない。
任意関数の内部動作や依存を完全に解析する機能も含まない。
expectは遅延した処理として保持し、blueprint取得時にはその内部のアサーション一覧まで展開しない。
文脈から得る値は、その取得方法をblueprintに保持する。
[プラグイン向けblueprint](../reference/metadata.md)を参照。

blueprintはreadonlyだが、利用者から渡されたオブジェクト内部まで複製・凍結しない。
コンテキストはnextへの追加フィールドを反映するたびに新しい入れ物へフィールドを引き継ぐが、フィールドが参照する資源や値は複製しない。
ケース間で独立した値を使うには、middleware・argsFromで生成する。

親のコンテキストの要求はTypeScript上の契約であり、実行時のスキーマではない。
要求は `new Test<R>()` のRだけで、供給元は指定しない。middlewareの配置から必要な時点を追跡し、その時点までに供給できるか合成時に検査する。時点の情報を広い型注釈で隠した場合は、group開始時から必要な可能性も含めて検査する。
`group` と `run` の型検査では不足を防ぐが、CLIは型チェックをせず、登録された定義の型引数を検査できない。
収集するテストファイルには親のコンテキストを要求しないルートを登録します。親のコンテキストが必要な子は、供給する親のgroupに追加してから登録します。

[登録ベースのCLI収集](../guides/registration.md)では、親のctx供給を要求しない完成定義だけを `registerTest` の型で受け付けます。CLIは型検査を実行せず、projectは登録を収集するファイルを選びます。登録を経ない完成定義は警告します。

middlewareの戻り値から後続コンテキストを推論するため、nextの完了値を返す必要がある。
`return await next(...)` のreturn忘れは型で防ぐが、nextの呼び出し回数や待機の正しさは実行時にも検査する。
finally内の早すぎる解放を型で防ぐことはできない。後処理がある場合は `return next(...)` ではなくawaitしてから返す。

## ケースの独立性

各caseは、他のcaseの実行有無・実行順に依存しないことを契約とします。
初版の標準実行器は直列・宣言順で実行しますが、その順序は利用者が依存できる保証ではありません。
将来のshuffle・parallel・sharding・複数process配置で順序や配置が変わっても意味が変わらないtestを前提とします。

各試行の中でも、生成例や縮小候補を評価するたびに環境を用意し、観測をやり直します。
process.env、module state、global、filesystem、外部DB等の利用者側の共有状態を自動で複製・復元する保証はありません。必要な初期化と復元はcase自身の実行境界に含めます。

順序を持つscenarioは通常case間の依存として表さず、[一つのケース内の操作列](../guides/flow.md)で検証します。
高価な環境の共有は共有資源を保持する期間の問題であり、flowとは区別します。

## 初版の実行契約

宣言位置の自動取得、構造化した失敗、各試行の結果、timeout・retry、eachを含めます。
timeout・retryはgroup、`.target()` の前後、ケースで項目ごとに継承・上書きします。middlewareの前処理期限・後処理期限は `middleware(fn, { timeout })` に持たせます。
未終了の処理・未完了の復元を次ケースへ持ち越しません。CLIは猶予超過後にworkerを終了し、得られた結果を中断・後処理未完了として報告します。

## 初版の実行器に含めないもの

- 並列実行、自動的な実行順変更
- watch、カバレッジ計測
- 任意のプロセス配置・複数workerでの共有資源管理。`resource` の `perRun` / `perWorker` は対応済みで、現行の実行workerは1つ。group単位では `group(middleware, [children])` も使える
- each専用のonly/skip/todo表記（未採用）
- signal、custom matcherの登録API、タグ・注記、snapshot
- ビルダーコールバックや任意の述語の静的解析
- 型チェックの内蔵（必要な場合は既存のTypeScript環境で検査する）

これらは標準の提供範囲であり、プラグインによるblueprintの利用方法を制限するものではありません。
expectの事前構造化は書き心地を保つ方式が未決です。初版は`e.ctx`を含む現行の書き方と遅延評価を契約にします。
CLIの変換・実行にはVite等の実行時依存を含めます。利用者に変換器やloaderの手動起動は要求しません。
特殊値やundefinedの扱いは[深い一致と評価](../reference/api-expect.md#深い一致と評価)を参照してください。

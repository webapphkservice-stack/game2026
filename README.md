# game2026

游戏大厅：Node.js 单端口网关 + 多款网页子游戏（掼蛋、升级、跑得快、德州扑克、麻将、中国象棋、大富翁、赛马、水果机、状元筹、升官图、港区大作战等）。

## 运行

```bash
npm install
npm start
```

默认监听 `http://localhost:8080`，部分子游戏目录有自己的 `package.json`，首次运行前需在对应目录执行 `npm install`。

`data/users.json` 为运行时用户数据，不纳入版本管理。

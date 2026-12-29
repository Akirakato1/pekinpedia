# Pekinpedia

[Search PekinWoof’s Summoner’s Rift games](https://akirakato1.github.io/pekinpedia/) from 2025 onward by champion, lane opponent, season or role. Check builds, runes and tips, then jump to the footage.

## How updates work

1. **Index uploads.** [GitHub Actions](.github/workflows/pages.yml) checks YouTube twice an hour. New uploads can appear in **Guide videos** before their match details are ready.
2. **Review games.** Codex runs hourly on the maintainer’s desktop. It checks footage and available match records, then adds timestamped tips from captions. If the desktop is offline, indexing continues and Codex catches up when it’s back online.
3. **Publish.** Codex audits [the archive](data/archive.json) before pushing to `main`. GitHub Actions checks it again and deploys to GitHub Pages.

[Review guide](docs/reviewing-games.md) · Run locally with `python -m http.server 8000` and open [localhost:8000](http://localhost:8000).

Unofficial fan project. Videos by [PekinWoof](https://www.youtube.com/@PekinWoof/videos). Game assets from [Riot Games](https://developer.riotgames.com/docs/lol#data-dragon).

# Pi skills

Install the bundle with `pi install npm:@taylorcjensen/pi-skills`. Start a new session. Ask for a task in plain language or type `/skill:review` followed by the change to review.

Skills are instructions, not permission to act. They do not install extensions, system packages, device drivers or service accounts. Check prerequisites in the individual `SKILL.md` files. Use the commands and paths for your own environment. Inspect helpers before running them. Confirm the target and obtain authorization before making live changes.

| Area | Skills | Example |
| --- | --- | --- |
| Planning and writing | `planning`, `research`, `review`, `writing`, `skill-creator` | Review a staged change or write setup instructions. |
| Creative work | `briefkit`, `image`, `color-expert`, `printing`, `recipe` | Prepare a decision brief, check a palette or lay out a landscape recipe. |
| Live production | `disguise`, `eos`, `grandma3`, `mvr`, `netgear-av`, `osc`, `production-reference`, `qlab` | Inspect an offline show export, check device documentation or identify a target before connecting. |
| Libraries and communication | `board-games`, `discord-search`, `hydrus`, `paperless`, `spark` | Compare games or search an authorized local archive. |
| Desktop and transfers | `hammerspoon`, `plik`, `rex-workflow`, `ssh-use` | Configure desktop automation or prepare a file for sharing. |

Use [Pi package filtering](https://docs.pi.dev/latest/packages) if you only need some skills or already have a skill with the same name. For example, replace the package string in the `packages` array of your agent settings with this object:

```json
{
  "source": "npm:@taylorcjensen/pi-skills",
  "skills": ["skills/review/SKILL.md", "skills/writing/SKILL.md"]
}
```

The [source directories](https://github.com/taylorcjensen/pi-toolkit/tree/main/skills) include the supporting scripts and references. The adapted skill creator includes attribution and an Apache 2.0 license. Original work is MIT licensed.

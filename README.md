# Pi Toolkit

Independent [Pi](https://pi.dev/) packages. Install only the extensions you want. Each npm package has its own entry point. Do not install this repository as one plugin.

## Git review

```sh
pi install npm:@taylorcjensen/pi-review-git
```

Start a new Pi session in a trusted repository. Ask Pi to list the staged files, compare two commits, or read a file at a particular revision. See [Git review](docs/review-git.md) for inputs and limits.

## Build

Use Node.js 22.19 or later and Git. Run `npm run build` from the repository root. The builder uses the tracked files listed by each package definition in [packages.json](packages.json). It creates a separate npm directory for each package under `dist/`. Run `npm pack --ignore-scripts` inside a generated directory to inspect its release archive.

[MIT license](LICENSE).

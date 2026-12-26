# Themes and backdrops

Open **Settings → Appearance**.

## Choose a theme

**Theme** has **Light**, **Dark** and **System**. Below it, choose one theme for light and one for dark. Pointing at a theme previews it, and a click keeps it. A theme whose text is hard to read, under 4.5:1 contrast, says so.

Change **Accent**, **Background** or **Foreground** to adjust the chosen theme. **Use … own colours** puts them back.

## Import and share

Under **Import and share**:

- **Copy Light theme** and **Copy Dark theme** copy your theme as one line of text. Paste one into **Import a share string** to add it.
- **Import file…** adds a Capsule theme or a color theme exported from a code editor, as a `.json` file. You can also drag the file onto **Theme**.
- **Open themes folder** shows your theme files.

Shared and imported themes never include a backdrop image.

## Backdrops

A backdrop shows behind the conversation. Under **Backdrop**, choose a scene, or **Choose image…** for a png, jpg, webp or gif of up to 8 MB. Capsule copies the image into your settings folder. **Fit**, **Opacity**, **Dim** and **Blur** adjust it. **Reset** goes back to what the theme uses, and **Clear backdrop** in the command palette turns it off.

If a backdrop would make text hard to read, Capsule dims it further.

## Write a theme file

Put a JSON file in `~/.capsule/themes/`, or in a project's `.capsule/themes/`. The file name is the theme's id. A project's theme wins over yours with the same id.

```json
{
  "$schema": "https://raw.githubusercontent.com/realbakari/Capsule-App/main/schemas/theme.schema.json",
  "name": "Dusk",
  "appearance": "dark",
  "tokens": { "base": "#14121c", "text": "#ece8f4", "accent": "#c9b37e" },
  "syntax": { "keyword": "#9fb4ff" },
  "backdrop": { "scene": "night" }
}
```

| Field | Values |
| --- | --- |
| `appearance` | `light` or `dark`. The theme is offered only for that one. |
| `tokens` | Colors by name. The schema lists them all. One you leave out keeps its built-in value. |
| `syntax` | A shorter way to write the `syntax-*` tokens. |
| `backdrop` | `scene` (`grain`, `mesh`, `night`, `dots`, `paper` or `none`), `image`, `fit` (`cover`, `contain` or `tile`), `opacity` and `dim` from 0 to 1, and `blur` in pixels. `light` and `dark` hold the same fields for one appearance. |

Colors are hex, `rgb()`, `hsl()` or `oklch()`. An image path must stay inside the theme's folder or your settings folder. Web addresses never load. Changes apply when you save, and mistakes are listed in **Settings → Diagnostics**.

To change a theme without editing its file, use your settings file:

```json
{
  "theme": { "dark": "dusk", "backdrop": { "dim": 0.3 } },
  "themeOverrides": { "dusk": { "accent": "#e0c27a" } }
}
```

A paired browser shows your theme and scene, but not images. Change them on your computer.

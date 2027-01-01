# Wind over Time

Wind direction and speed over time for Grafana 10.4 and later.

## Screenshots

| Direction colored by speed | Aligned direction and speed |
| --- | --- |
| ![Direction colored by speed](docs/wind-colour-dark.png) | ![Aligned direction and speed](docs/wind-aligned-dark.png) |

| Sector-time map | Wind barbs |
| --- | --- |
| ![Sector-time map](docs/wind-sectors-dark.png) | ![Wind barbs](docs/wind-barbs-dark.png) |

| Light theme | DWD 10-minute means |
| --- | --- |
| ![Aligned direction and speed light theme](docs/wind-aligned-light.png) | ![DWD 10-minute means](docs/wind-dwd-aligned-dark.png) |

### Reading the sector-time map

Color shows the mean speed in each occupied sector. Block width shows how long the wind stayed in that sector. For example 45 minutes of S and 15 minutes of SW fill 75% and 25% of their bins. Each block sits centered in its angular bin. The minimum width is 1.5 pixels and capped at one bin. Hover for exact duration and speed. Calm periods and gaps count toward the window. The **Time in sector** opacity option brings back full-width blocks.

**Fit direction range** trims empty space around the observed sectors. It works for winds that cross north too. Turn it off for a fixed 0 to 360 degree axis. Set a fixed **Color scale maximum** in m/s to compare colors across time ranges. Zero means automatic scaling. A triangle marks sector means above the limit. The tooltip still shows the full value.

Overlays are off by default.

- **Circular mean** draws the duration weighted mean direction. It can fall between two observed directions. The line breaks at gaps and at the axis seam.
- **Circular spread** shades one circular standard deviation on each side of the mean. It shows how much the direction varies inside a window.
- **Directional concentration (R)** plots the mean resultant length on a separate 0 to 1 scale. Aligned winds approach 1. Equal opposing winds cancel at 0. Windows with fewer than two directional observations stay blank.

| Simulated S to SW transition at 5 m/s | Simulated north crossing with a gap and above-scale speeds |
| --- | --- |
| ![Duration and circular mean](docs/wind-sector-duration.png) | ![North crossing in light mode](docs/wind-sector-north.png) |

### Status colors and markers

| What you see | What it means |
| --- | --- |
| Orange band and open orange circle | Calm window. Speed is zero or below the calm threshold so no direction is drawn. |
| Hatched band and gray diamond | Not enough data. Speed or direction coverage is below the minimum. |
| Solid gray band and gray diamond | Mean direction is undefined. The direction vectors nearly cancel. The sector-time map keeps the individual blocks and the diamond. |
| Open circles and diamonds in the left gutter | Repeat the calm and no-direction states next to the time axis. Gaps stay visible even when the band is a thin line. |

## Settings

| Setting | Options |
| --- | --- |
| View | Direction colored by speed. Aligned direction and speed. Sector-time map. Wind barbs. |
| Fields | Auto-detect or pick one time, speed and direction frame per station |
| Interpretation | Individual observations or reported values that are not averaged again |
| Units | m/s, km/h, kn or mph for speed. Degrees or radians for direction. Wind from or wind to. |
| Windows | Window duration, hold limit and minimum coverage |
| Calm | Speed below which a reading counts as calm. Zero always counts as calm. Calm readings are not used for direction. |
| Display | Sector width and optional circular standard deviation |
| Colors | Cividis, Viridis, Magma, Inferno or custom speed limits. Fixed bands or an Oklab gradient. |

## Optional gust reports

Set **Gust field (optional)** under **Fields** and choose the **Gust reports** view. Supply one frame with one row per report. Each row needs a timestamp and a peak speed in the input unit. No ordinary wind fields are needed.

For directional reports also set **Gust direction field (optional)**. It holds the bearing of the peak in that row. Several rows can share the same time. Diamonds show direction and color shows speed. Reports without a usable direction land in the `?` column. Zero speed reports also go there. If no row has a bearing the horizontal axis shows speed instead.

At identical coordinates a heavier outline marks multiple reports. Color shows the highest speed there. Hover lists up to twelve speeds. Larger groups show their count and maximum. CSV keeps all rows. In dense plots the diamonds shrink and faster gusts are drawn last. Remove duplicate deliveries upstream.

Only supplied reports are used. Missing values, negative values and non-finite values are dropped. So are speeds above 150 m/s. A zero is a valid report.

For scalar gusts leave the gust direction empty and enable **Compare window peaks with wind** in a wind view. The line shows wind speed. Each diamond marks the highest reported gust inside a window at its report time. Equal maxima keep the earliest report. In reported mode each point keeps its own timestamp. The speed axis covers both series. Gusts have no line, no forward hold, no sector direction and no effect on the color scale. The CSV adds the gust speed and the UTC report time. Below 560 px a peak label replaces the extra axis. The aligned view still needs 560 px.

The report timestamp is not always the instant of the peak. [Open-Meteo](https://open-meteo.com/en/docs) reports the maximum of the preceding hour in its hourly gust field. Wind speed or direction at the end of that hour cannot give the gust direction. For measured gusts check the averaging period of the instrument. For example the [Met Office](https://weather.metoffice.gov.uk/guides/observations/how-we-measure-wind) uses a three second definition.

## Forecast window

**Last** in Grafana sets the maximum lookback. Pick 30 days and the chart still shows only the 14 days that have data. Gaps between observations stay visible. A valid zero speed counts as calm.

Enable **Extend range with forecast** under **Time window** and set **Forecast hours**. The range is 1 to 720 hours and the default is 56. The horizon starts at the selected end even during historical replay. The panel trims empty edges on both sides before it picks the aggregation interval. Reported values keep their exact timestamps. Each observation covers up to one typical sampling interval at the right edge. The maximum hold and the horizon limit that. A dashed **Prognosestart** line marks the boundary when both sides are visible. Time runs upward and labels use the dashboard time zone.

The datasource must deliver past and future samples with their real valid timestamps. This option only changes rendering and analysis limits. It does not fetch forecasts, expand a query, shift timestamps or invent data. Instant or table queries help when the dashboard range would exclude future valid times. Missing values keep normal gap and coverage handling. Set a suitable maximum hold for hourly forecast data. The option is off by default.

## Data format

The panel takes one Grafana time field and two numeric fields.

```csv
time,speed,direction
2026-07-18T00:00:00Z,4.2,359
2026-07-18T00:00:01Z,4.4,1
```

Directions are measured clockwise from true north. Set the units and direction convention in the panel settings.

## Installation

Build with Node.js 24.5 or later.

```sh
npm ci && npm run build
```

Copy the contents of `dist/` to `<Grafana plugin directory>/grafana-wind-over-time/`.

To load the unsigned build set `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS=grafana-wind-over-time`. Restart Grafana and select **Wind over Time**.

For an existing installation rename `homelab-windovertime-panel` to `grafana-wind-over-time`. Check the unsigned plugin list, the plugin directory and the dashboard panel identifiers. The identifiers live in `type` or `vizConfig.group`. Keep the panel options and any other entries in the unsigned plugin list. The new ID matches this repository name.

## License

[AGPL-3.0-only](LICENSE)

Grafana scaffolding: [Apache-2.0](LICENSES/Apache-2.0.txt)

Color tables: [Matplotlib](LICENSES/Matplotlib.txt)

## LLM Usage Disclosure

This plugin lived in my own Git for a while and ran on my weather station. Most of it is hand-written. I used LLMs to polish code style and to build an edge case fuzzer. The fuzzer found a few bugs. LLMs also helped build the test setup that runs against several older Grafana versions.

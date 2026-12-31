# Wind over Time

Wind direction and speed over time for Grafana 10.4 and later.

## Screenshots

| Direction colored by speed                               | Aligned direction and speed                                |
| -------------------------------------------------------- | ---------------------------------------------------------- |
| ![Direction colored by speed](docs/wind-colour-dark.png) | ![Aligned direction and speed](docs/wind-aligned-dark.png) |

| Sector–time map                                | Wind barbs                              |
| ---------------------------------------------- | --------------------------------------- |
| ![Sector–time map](docs/wind-sectors-dark.png) | ![Wind barbs](docs/wind-barbs-dark.png) |

| Light theme                                                              | DWD 10-minute means                                    |
| ------------------------------------------------------------------------ | ------------------------------------------------------ |
| ![Aligned direction and speed, light theme](docs/wind-aligned-light.png) | ![DWD 10-minute means](docs/wind-dwd-aligned-dark.png) |

### Reading the sector–time map

Color shows the mean speed in each occupied sector. Block width shows the
fraction of the displayed window spent in that sector. For 45 minutes of S and
15 minutes of SW, the two blocks occupy 75% and 25% of their respective bins.
Each block is centered in its angular bin. The 1.5 pixel minimum is capped at
one bin. Hover for exact duration and speed. Calm periods and gaps count toward
the window. **Time in sector → Opacity** restores the original full-width blocks.

**Fit direction range** removes unused space around the observed sectors,
including winds spanning north. Disable it for a fixed 0–360° axis. Use a
fixed **Color scale maximum** in m/s for comparable colors across time ranges.
Zero selects automatic scaling. A triangle marks sector means above the limit.
The tooltip retains the full value.

Optional overlays are off by default.

- **Circular mean** traces the duration-weighted mean direction. It can fall
  between two observed directions. The line breaks at gaps, undefined means
  and jumps across the axis seam.
- **Circular spread** shades one circular standard deviation on each side of
  the mean. It describes variation in the wind direction within each window.
- **Directional concentration (R)** plots the mean resultant length on a
  separate 0–1 scale. Aligned winds approach 1. Opposing winds of equal
  duration cancel at 0. Windows with fewer than two directional observations
  are left blank.

| Simulated S to SW transition at 5 m/s | Simulated north crossing with a gap and above-scale speeds |
| --- | --- |
| ![Duration and circular mean](docs/wind-sector-duration.png) | ![North crossing in light mode](docs/wind-sector-north.png) |

### Status colors and markers

| What you see                                 | What it means                                                                                                                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Orange band, open orange circle              | Calm window. Speed is zero or below the calm threshold, so no direction is drawn.                                                                                              |
| Hatched band, gray diamond                   | Window with too little data: speed or direction coverage is below the minimum.                                                                                                 |
| Solid gray band, gray diamond                | Mean direction is undefined. The direction vectors nearly cancel. The sector–time map keeps the individual blocks and the diamond. |
| Open circles and diamonds in the left gutter | Repeat the calm and no-direction states next to the time axis, so gaps stay visible when the band is only a thin line.                                                         |

## Settings

| Setting        | Options                                                                                            |
| -------------- | -------------------------------------------------------------------------------------------------- |
| View           | Direction colored by speed, direction and aligned speed, sector–time map or wind barbs             |
| Fields         | Auto-detect or select one time, speed and direction frame per station                              |
| Interpretation | Individual observations or reported values that are not averaged again                             |
| Units          | m/s, km/h, kn or mph for speed. Degrees or radians for direction, measured as wind from or wind to |
| Windows        | Window duration, hold limit and minimum coverage                                                   |
| Calm           | Speed below which a reading counts as calm. Zero always counts as calm. Calm readings are not used for direction |
| Display        | Sector width and optional circular standard deviation                                              |
| Colors         | Cividis, Viridis, Magma, Inferno or custom speed limits, with fixed bands or an Oklab gradient     |

## Optional gust reports

Choose **Fields → Gust field (optional)** and the **Gust reports** view.
Supply a single frame with one row per report, a timestamp and a peak
speed in the configured input unit. No ordinary wind fields are required.
For directional reports select **Gust direction field (optional)** with
the bearing of each peak in that row. Several bearings can share the same
time. Diamonds show direction and colour shows speed. The ? column holds
reports without a usable direction, including zero speed. When no bearing
is available anywhere, the horizontal axis shows speed instead.
At identical coordinates a heavier outline marks multiple reports. Colour
shows the highest speed there. Hover for up to twelve speeds. Larger groups show their count
and maximum. CSV retains all rows. In dense plots the diamonds shrink
and faster gusts are drawn last to keep peaks visible. Remove duplicate deliveries upstream. Only supplied reports are
used. Missing, negative and non-finite values and speeds above 150 m/s
are omitted. A zero is a valid report.

For scalar gusts in the ordinary wind frame, leave the gust direction
empty and enable **Compare window peaks with wind** in a wind view.
The line shows wind speed. Each diamond marks the maximum reported gust
in a window at its original report time. Equal maxima keep the earliest
report. In reported mode each point retains its own timestamp. The speed
axis includes both series. Gusts have no connecting line, forward hold,
sector direction or effect on the colour scale. The CSV adds the gust
speed and UTC report time. On compact charts below 560 px a peak label
replaces the extra axis. The aligned view still requires 560 px.

The report timestamp is not necessarily the instant of the peak.
[Open-Meteo](https://open-meteo.com/en/docs) reports the maximum of the
preceding hour in its hourly gust field. A sampled wind speed or a
direction at the end of that hour cannot establish the gust direction.
For measured gusts, check the instrument averaging period, for example
the [Met Office three-second definition](https://weather.metoffice.gov.uk/guides/observations/how-we-measure-wind).

## Forecast window

Grafana’s **Last** selection sets the maximum lookback. With 30 days selected
and 14 days of wind data, the chart shows the available 14 days. Gaps between
observations remain visible. A valid zero speed counts as calm.

Enable **Time window → Extend range with forecast** and set **Forecast hours**
(1–720 hours, default 56). The horizon starts at the selected end, even during
historical replay. The panel trims empty edges on both sides before choosing
the aggregation interval. Reported values use their exact timestamps.
Individual observations represent up to one typical sampling interval at the
right edge, limited by the maximum hold and the selected horizon.
A dashed **Prognosestart** line marks the boundary when both sides are visible.
Time runs upward and labels use the dashboard time zone.

The datasource must supply past and future samples with their **actual valid
timestamps**. Enabling this option only changes rendering and analysis limits;
it does not fetch forecasts, expand a datasource query, shift timestamps or invent
future data. Instant/table queries are useful when the dashboard query range
would otherwise exclude future valid times. Missing values retain normal gap and
coverage handling; set a suitable maximum hold for hourly forecast data.
The option defaults to off, preserving existing observation panels.

## Data format

The panel takes one Grafana time field and two numeric fields:

```csv
time,speed,direction
2026-07-18T00:00:00Z,4.2,359
2026-07-18T00:00:01Z,4.4,1
```

Directions are measured clockwise from true north. Set the units and direction convention in the panel settings.

## Installation

Build with Node.js 24.5 or later:

```sh
npm ci && npm run build
```

Copy the contents of `dist/` to `<Grafana plugin directory>/grafana-wind-over-time/`.

To load the unsigned build, set `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS=grafana-wind-over-time`, restart Grafana, then select **Wind over Time**.

For an existing installation, replace `homelab-windovertime-panel` with
`grafana-wind-over-time` in the unsigned plugin list, plugin directory
and dashboard panel identifiers (`type` or `vizConfig.group`). Preserve the
panel options and any other entries in the unsigned plugin list. The ID
matches this repository name for private installations.


## License

[AGPL-3.0-only](LICENSE).

Grafana scaffolding: [Apache-2.0](LICENSES/Apache-2.0.txt).

Color tables: [Matplotlib](LICENSES/Matplotlib.txt).


## LLM Usage Disclosure

This plugin lived in my self-hosted Git for a while and was used for my weather station. 

It's mostly hand-written but I used LLMs to polish up the code style a bit and creating an edge case fuzzer which found a few things.

Also the infrastructure for testing it against several older Grafana versions automatically was created with it.
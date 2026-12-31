import { FieldConfigProperty, PanelPlugin } from '@grafana/data';
import { SpeedColorsEditor } from './components/SpeedColorsEditor';
import { WindHistoryPanel } from './components/WindHistoryPanel';
import type { Options } from './types';
import { COLOUR_SCALES, DEFAULT_OPTIONS, SPEED_UNITS, VIEWS } from './types';

const DATA = 'Fields';
const STATISTICS = 'Statistics';
const DISPLAY = 'Axis & labels';
const COLORS = 'Legend & colors';

export const plugin = new PanelPlugin<Options>(WindHistoryPanel)
  .setPanelOptions((builder) =>
    builder
      .addSelect({ path: 'view', name: 'View', defaultValue: DEFAULT_OPTIONS.view, settings: { options: VIEWS } })
      .addRadio({
        path: 'dataKind',
        name: 'Data interpretation',
        description:
          'Use individual observations only if your query returns them unbinned. Reported values are not averaged again.',
        category: [DATA],
        defaultValue: DEFAULT_OPTIONS.dataKind,
        settings: {
          options: [
            { value: 'instantaneous', label: 'Individual observations' },
            { value: 'reported', label: 'Reported values / means' },
          ],
        },
      })
      .addTextInput({
        path: 'frameRefId',
        name: 'Query reference',
        category: [DATA],
        description: 'Query reference such as A. The panel uses one time, speed and direction frame for one station.',
        defaultValue: DEFAULT_OPTIONS.frameRefId,
      })
      .addBooleanSwitch({
        path: 'forecastWindow',
        name: 'Extend range with forecast',
        category: ['Time window'],
        defaultValue: false,
        description:
          'Use available data within the Grafana selection and include forecasts after its end. Empty edges are trimmed.',
      })
      .addNumberInput({
        path: 'futureHours',
        name: 'Forecast hours',
        category: ['Time window'],
        description:
          'Maximum hours after the selected end. The time axis stops when forecast data ends. Your query must return future timestamps.',
        defaultValue: DEFAULT_OPTIONS.futureHours,
        settings: { min: 1, max: 720 },
        showIf: (options) => options.forecastWindow,
      })
      .addFieldNamePicker({
        path: 'timeField',
        name: 'Time field',
        category: [DATA],
        defaultValue: DEFAULT_OPTIONS.timeField,
        settings: { placeholderText: 'Auto-detect', noFieldsMessage: 'No fields found' },
      })
      .addFieldNamePicker({
        path: 'speedField',
        name: 'Speed field',
        category: [DATA],
        defaultValue: DEFAULT_OPTIONS.speedField,
        settings: { placeholderText: 'Auto-detect', noFieldsMessage: 'No fields found' },
      })
      .addFieldNamePicker({
        path: 'directionField',
        name: 'Direction field',
        category: [DATA],
        defaultValue: DEFAULT_OPTIONS.directionField,
        settings: { placeholderText: 'Auto-detect', noFieldsMessage: 'No fields found' },
      })
      .addFieldNamePicker({
        path: 'gustField',
        name: 'Gust field (optional)',
        category: [DATA],
        description:
          'Enable the Gust reports view with a separate peak speed field. Each row is a report. Use the configured input speed unit.',
        defaultValue: DEFAULT_OPTIONS.gustField,
        settings: { placeholderText: 'Off', noFieldsMessage: 'No fields found' },
      })
      .addFieldNamePicker({
        path: 'gustDirectionField',
        name: 'Gust direction field (optional)',
        category: [DATA],
        description:
          'Direction measured for this gust. Leave empty for a speed-only plot. Do not select ordinary wind direction.',
        defaultValue: DEFAULT_OPTIONS.gustDirectionField,
        settings: { placeholderText: 'No direction', noFieldsMessage: 'No fields found' },
      })
      .addBooleanSwitch({
        path: 'showGustPeaks',
        name: 'Compare window peaks with wind',
        category: [DATA],
        defaultValue: false,
        description:
          'For scalar reports in the wind frame only. The Gust reports view preserves all individual reports.',
        showIf: (o) => Boolean(o.gustField) && !o.gustDirectionField && o.view !== 'gusts',
      })
      .addSelect({
        path: 'inputUnit',
        name: 'Input speed unit',
        category: [DATA],
        description: 'Unit of the incoming speed values. This overrides the unit set in the field formatting.',
        defaultValue: DEFAULT_OPTIONS.inputUnit,
        settings: { options: SPEED_UNITS.map((unit) => ({ value: unit, label: unit })) },
      })
      .addRadio({
        path: 'directionUnit',
        name: 'Input direction unit',
        category: [DATA],
        defaultValue: DEFAULT_OPTIONS.directionUnit,
        settings: {
          options: [
            { value: 'degrees', label: 'Degrees' },
            { value: 'radians', label: 'Radians' },
          ],
        },
      })
      .addRadio({
        path: 'directionConvention',
        name: 'Input direction convention',
        category: [DATA],
        description:
          'Directions are clockwise from true north. Convert magnetic bearings before passing them to the panel.',
        defaultValue: DEFAULT_OPTIONS.directionConvention,
        settings: {
          options: [
            { value: 'from', label: 'From (meteorological)' },
            { value: 'to', label: 'To (converted to from)' },
          ],
        },
      })

      .addNumberInput({
        path: 'windowSeconds',
        name: 'Window duration (s)',
        category: [STATISTICS],
        description:
          'Windows line up with the dashboard time zone and do not overlap. The first and last windows are clipped to the selected time range. Above 2,000 windows the panel uses a larger window size.',
        defaultValue: DEFAULT_OPTIONS.windowSeconds,
        settings: { min: 1 },
        showIf: (options) => options.dataKind === 'instantaneous',
      })
      .addNumberInput({
        path: 'maxGapSeconds',
        name: 'Maximum hold / connection gap (s)',
        category: [STATISTICS],
        description:
          'How long a reading is held forward, or the gap that breaks lines in the reported-values view. Zero uses three times the median spacing between timestamps.',
        defaultValue: DEFAULT_OPTIONS.maxGapSeconds,
        settings: { min: 0 },
      })
      .addNumberInput({
        path: 'minCoverage',
        name: 'Minimum temporal coverage',
        category: [STATISTICS],
        description:
          'Minimum share of a window with data before a value is shown. Speed coverage is measured against the window, direction coverage against non-calm time.',
        defaultValue: DEFAULT_OPTIONS.minCoverage,
        settings: { min: 0.01, max: 1, step: 0.05 },
        showIf: (options) => options.dataKind === 'instantaneous',
      })
      .addNumberInput({
        path: 'calmThreshold',
        name: 'Calm threshold (m/s)',
        category: [STATISTICS],
        description:
          'Speeds below this value count as calm. Zero always counts as calm. Calm samples are not used for direction.',
        defaultValue: DEFAULT_OPTIONS.calmThreshold,
        settings: { min: 0, step: 0.1 },
      })

      .addBooleanSwitch({
        path: 'showSpread',
        name: 'Show circular standard deviation',
        category: [DISPLAY],
        description: 'Shows how much direction varies within each window. Needs at least two readings.',
        defaultValue: DEFAULT_OPTIONS.showSpread,
        showIf: (options) => options.dataKind === 'instantaneous' && ['colour', 'aligned'].includes(options.view),
      })
      .addRadio({
        path: 'durationEncoding',
        name: 'Time in sector',
        category: [DISPLAY],
        defaultValue: DEFAULT_OPTIONS.durationEncoding,
        settings: {
          options: [
            { value: 'width', label: 'Block width' },
            { value: 'opacity', label: 'Opacity' },
          ],
        },
        showIf: (options) => options.view === 'sectors',
      })
      .addNumberInput({
        path: 'speedMaximum',
        name: 'Color scale maximum (m/s)',
        category: [COLORS],
        defaultValue: 0,
        description:
          'Use 0 for automatic scaling. A fixed limit keeps colors comparable across time ranges. Triangles mark values above the scale.',
        settings: { min: 0, step: 1 },
        showIf: (options) => options.view === 'sectors',
      })
      .addBooleanSwitch({
        path: 'adaptiveAxis',
        name: 'Fit direction range',
        description: 'Zoom to occupied sectors across north. Disable for a fixed 360° axis.',
        category: [DISPLAY],
        defaultValue: DEFAULT_OPTIONS.adaptiveAxis,
        showIf: (options) => options.view === 'sectors',
      })
      .addBooleanSwitch({
        path: 'sectorMean',
        name: 'Circular mean',
        description: 'Connect adjacent windows with a defined mean direction.',
        category: [DISPLAY],
        defaultValue: DEFAULT_OPTIONS.sectorMean,
        showIf: (options) => options.view === 'sectors',
      })
      .addBooleanSwitch({
        path: 'sectorSpread',
        name: 'Circular spread',
        description: 'Shade one circular standard deviation on each side of the mean.',
        category: [DISPLAY],
        defaultValue: DEFAULT_OPTIONS.sectorSpread,
        showIf: (options) => options.view === 'sectors' && options.sectorMean,
      })
      .addBooleanSwitch({
        path: 'showConcentration',
        name: 'Directional concentration (R)',
        description: 'Show the mean resultant length from 0 (canceling directions) to 1 (consistent direction).',
        category: [DISPLAY],
        defaultValue: DEFAULT_OPTIONS.showConcentration,
        showIf: (options) => options.view === 'sectors',
      })
      .addSelect({
        path: 'sectorWidth',
        name: 'Sector width (°)',
        category: [DISPLAY],
        description: 'Width of each direction bin in the sector map. Occupied sectors show their mean speed.',
        defaultValue: DEFAULT_OPTIONS.sectorWidth,
        settings: { options: [5, 10, 15, 20, 30, 45, 90].map((width) => ({ value: width, label: `${width}°` })) },
        showIf: (options) => options.view === 'sectors',
      })
      .addSelect({
        path: 'displayUnit',
        name: 'Display speed unit',
        description:
          'Unit used for axes, color labels, tooltips and CSV exports. Wind-barb feathers always stay in knots.',
        category: [DISPLAY],
        defaultValue: DEFAULT_OPTIONS.displayUnit,
        settings: { options: SPEED_UNITS.map((unit) => ({ value: unit, label: unit })) },
      })
      .addSelect({
        path: 'colourScale',
        name: 'Colors',
        category: [COLORS],
        description: 'Color scale for direction, sectors and directed gusts.',
        defaultValue: DEFAULT_OPTIONS.colourScale,
        settings: { options: COLOUR_SCALES },
        showIf: (options) => ['colour', 'sectors', 'gusts'].includes(options.view),
      })
      .addRadio({
        path: 'speedColorInterpolation',
        name: 'Color mapping',
        category: [COLORS],
        defaultValue: DEFAULT_OPTIONS.speedColorInterpolation,
        description: 'Steps give each speed band a single color. Gradient blends between the limits in Oklab.',
        settings: {
          options: [
            { value: 'steps', label: 'Steps' },
            { value: 'gradient', label: 'Gradient' },
          ],
        },
        showIf: (options) =>
          options.colourScale === 'speedStops' && ['colour', 'sectors', 'gusts'].includes(options.view),
      })
      .addCustomEditor({
        id: 'speedColors',
        path: 'speedColors',
        name: 'Speed colors',
        category: [COLORS],
        defaultValue: DEFAULT_OPTIONS.speedColors,
        editor: SpeedColorsEditor,
        description: 'Limits are stored in m/s, so changing the editing unit keeps the same physical limits.',
        showIf: (options) =>
          options.colourScale === 'speedStops' && ['colour', 'sectors', 'gusts'].includes(options.view),
      })
  )
  .useFieldConfig({ disableStandardOptions: Object.values(FieldConfigProperty) });

# Changelog

v0.0.2

- Add an optional independent past/forecast window (default 24 h / 56 h).
- Mark the selected end hour while preserving real forecast timestamps and missing windows.

Unreleased

- Use the dashboard time zone instead of UTC.
- Use a larger window size instead of failing above 2,000 windows.
- Leave windows after the current time empty.
- Don't hatch the first window when the first reading comes shortly after the range start.
- Draw points and markers at the middle of their window.

v0.0.1 - Initial Version

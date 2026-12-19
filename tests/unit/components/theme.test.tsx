import { renderHook } from '@testing-library/react';
import { useTheme2 } from '@grafana/ui';
import { completeTheme, useSafeTheme, useStyles } from '../../../src/components/theme';

jest.mock('@grafana/ui', () => ({ useTheme2: jest.fn() }));

const mockedUseTheme = useTheme2 as jest.Mock;

describe('completeTheme', () => {
  it.each([undefined, null, {}])('falls back to the default theme for %p', (partial) => {
    const theme = completeTheme(partial);
    expect(theme.colors.text.primary).toEqual(expect.any(String));
    expect(theme.typography.fontSize).toEqual(expect.any(Number));
    expect(theme.spacing(1)).toEqual(expect.any(String));
  });

  it('keeps provided values and fills the rest', () => {
    const theme = completeTheme({ isDark: true, colors: { text: { primary: '#123456' } } });
    expect(theme.isDark).toBe(true);
    expect(theme.colors.text.primary).toBe('#123456');
    expect(theme.colors.text.secondary).toEqual(expect.any(String));
  });

  it('replaces values of a different shape', () => {
    expect(completeTheme({ typography: 'broken' }).typography).toBe('broken');
    expect(completeTheme({ colors: { text: null } }).colors.text.primary).toEqual(expect.any(String));
  });
});

describe('theme hooks', () => {
  afterEach(() => mockedUseTheme.mockReset());

  it('completes a partial theme from context', () => {
    mockedUseTheme.mockReturnValue({ colors: {} });
    const { result } = renderHook(() => useSafeTheme());
    expect(result.current.typography.fontSize).toEqual(expect.any(Number));
    expect(result.current.colors.border.weak).toEqual(expect.any(String));
  });

  it('memoises styles per theme', () => {
    mockedUseTheme.mockReturnValue({});
    const getStyles = jest.fn((theme: { isDark: boolean }) => ({ dark: theme.isDark }));
    const { result, rerender } = renderHook(() => useStyles(getStyles));
    rerender();
    expect(result.current).toEqual({ dark: true });
    expect(getStyles).toHaveBeenCalledTimes(1);
  });
});

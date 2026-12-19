import path from 'node:path';
import { copyFilePatterns } from './.config/bundler/copyFiles.ts';
import type { Configuration } from 'webpack';
import grafanaConfig, { type Env } from './.config/webpack/webpack.config.ts';
import CopyWebpackPlugin from 'copy-webpack-plugin';

export default async function config(env: Env): Promise<Configuration> {
  for (const pattern of copyFilePatterns) {
    if (pattern.from.startsWith('img/screenshots/')) {
      pattern.from = path.resolve('docs', path.basename(pattern.from));
    }
    if (pattern.from.endsWith('README.md')) {
      pattern.from = path.resolve('README.md');
      Object.assign(pattern, {
        transform: (content: Buffer) => content.toString().replaceAll('(docs/', '(img/screenshots/'),
      });
    }
  }
  const base = await grafanaConfig(env);
  return {
    ...base,
    entry: { module: './module.ts' },
    plugins: [
      ...(base.plugins ?? []),
      new CopyWebpackPlugin({
        patterns: [{ from: path.resolve('LICENSES'), to: 'LICENSES' }],
      }),
    ],
  };
}

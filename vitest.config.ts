import {defineConfig} from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['src/**/*.spec.ts', 'ui/**/*.spec.ts'],
        setupFiles: ['src/testing/env.ts'],
        coverage: {
            provider: 'v8',
            include: ['src/**/*.ts', 'ui/call-tool.ts', 'ui/connect.ts', 'ui/tmdb-discover/sort.ts'],
            exclude: ['src/**/*.spec.ts', 'src/testing/**', 'src/**/types.ts'],
            thresholds: {lines: 80, functions: 80, branches: 80, statements: 80}
        }
    }
});

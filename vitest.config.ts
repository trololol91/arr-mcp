import {defineConfig} from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['src/**/*.spec.ts'],
        setupFiles: ['src/testing/env.ts'],
        coverage: {
            provider: 'v8',
            include: ['src/**/*.ts'],
            exclude: ['src/**/*.spec.ts', 'src/testing/**', 'src/index.ts', 'src/**/types.ts'],
            thresholds: {lines: 80, functions: 80, branches: 80, statements: 80}
        }
    }
});

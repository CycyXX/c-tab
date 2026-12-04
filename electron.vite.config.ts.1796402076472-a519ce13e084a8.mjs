import "node:module";
import { resolve } from "node:path";
import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import { alphaTab } from "@coderline/alphatab-vite";
// electron.vite.config.ts
var electron_vite_config_default = defineConfig({
	main: { build: {
		externalizeDeps: true,
		rollupOptions: { input: { index: resolve("src/main/index.ts") } }
	} },
	preload: { build: {
		externalizeDeps: true,
		rollupOptions: {
			input: { index: resolve("src/preload/index.ts") },
			output: {
				format: "cjs",
				entryFileNames: "[name].cjs"
			}
		}
	} },
	renderer: {
		root: resolve("src/renderer"),
		base: "./",
		plugins: [react(), alphaTab()],
		build: { rollupOptions: { input: { index: resolve("src/renderer/index.html") } } }
	}
});
export { electron_vite_config_default as default };

//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiZWxlY3Ryb24udml0ZS5jb25maWcuanMiLCJuYW1lcyI6W10sInNvdXJjZXMiOlsiQzovVXNlcnMvY3lyaWwvRG9jdW1lbnRzL1NlbGZtYWRlX1Rvb2xzL0MtVGFiL2VsZWN0cm9uLnZpdGUuY29uZmlnLnRzIl0sInNvdXJjZXNDb250ZW50IjpbImltcG9ydCB7IHJlc29sdmUgfSBmcm9tICdub2RlOnBhdGgnO1xuaW1wb3J0IHsgZGVmaW5lQ29uZmlnIH0gZnJvbSAnZWxlY3Ryb24tdml0ZSc7XG5pbXBvcnQgcmVhY3QgZnJvbSAnQHZpdGVqcy9wbHVnaW4tcmVhY3QnO1xuaW1wb3J0IHsgYWxwaGFUYWIgfSBmcm9tICdAY29kZXJsaW5lL2FscGhhdGFiLXZpdGUnO1xuXG5leHBvcnQgZGVmYXVsdCBkZWZpbmVDb25maWcoe1xuICBtYWluOiB7XG4gICAgYnVpbGQ6IHtcbiAgICAgIGV4dGVybmFsaXplRGVwczogdHJ1ZSxcbiAgICAgIHJvbGx1cE9wdGlvbnM6IHsgaW5wdXQ6IHsgaW5kZXg6IHJlc29sdmUoJ3NyYy9tYWluL2luZGV4LnRzJykgfSB9LFxuICAgIH0sXG4gIH0sXG4gIHByZWxvYWQ6IHtcbiAgICBidWlsZDoge1xuICAgICAgZXh0ZXJuYWxpemVEZXBzOiB0cnVlLFxuICAgICAgcm9sbHVwT3B0aW9uczoge1xuICAgICAgICBpbnB1dDogeyBpbmRleDogcmVzb2x2ZSgnc3JjL3ByZWxvYWQvaW5kZXgudHMnKSB9LFxuICAgICAgICBvdXRwdXQ6IHsgZm9ybWF0OiAnY2pzJywgZW50cnlGaWxlTmFtZXM6ICdbbmFtZV0uY2pzJyB9LFxuICAgICAgfSxcbiAgICB9LFxuICB9LFxuICByZW5kZXJlcjoge1xuICAgIHJvb3Q6IHJlc29sdmUoJ3NyYy9yZW5kZXJlcicpLFxuICAgIGJhc2U6ICcuLycsXG4gICAgcGx1Z2luczogW3JlYWN0KCksIGFscGhhVGFiKCldLFxuICAgIGJ1aWxkOiB7XG4gICAgICByb2xsdXBPcHRpb25zOiB7IGlucHV0OiB7IGluZGV4OiByZXNvbHZlKCdzcmMvcmVuZGVyZXIvaW5kZXguaHRtbCcpIH0gfSxcbiAgICB9LFxuICB9LFxufSk7XG4iXSwibWFwcGluZ3MiOiI7Ozs7OztBQUtBLElBQUEsK0JBQWUsYUFBYTtDQUMxQixNQUFNLEVBQ0osT0FBTztFQUNMLGlCQUFpQjtFQUNqQixlQUFlLEVBQUUsT0FBTyxFQUFFLE9BQU8sUUFBUSxtQkFBbUIsRUFBRSxFQUFFO0NBQ2xFLEVBQ0Y7Q0FDQSxTQUFTLEVBQ1AsT0FBTztFQUNMLGlCQUFpQjtFQUNqQixlQUFlO0dBQ2IsT0FBTyxFQUFFLE9BQU8sUUFBUSxzQkFBc0IsRUFBRTtHQUNoRCxRQUFRO0lBQUUsUUFBUTtJQUFPLGdCQUFnQjtHQUFhO0VBQ3hEO0NBQ0YsRUFDRjtDQUNBLFVBQVU7RUFDUixNQUFNLFFBQVEsY0FBYztFQUM1QixNQUFNO0VBQ04sU0FBUyxDQUFDLE1BQU0sR0FBRyxTQUFTLENBQUM7RUFDN0IsT0FBTyxFQUNMLGVBQWUsRUFBRSxPQUFPLEVBQUUsT0FBTyxRQUFRLHlCQUF5QixFQUFFLEVBQUUsRUFDeEU7Q0FDRjtBQUNGLENBQUMifQ==
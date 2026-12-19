import { scan } from 'react-scan'

// 由 vite.config.ts 的 dev 插件注入为首个模块脚本，必须早于 React 执行以安装 DevTools Hook
scan()

/** 应用入口：注册状态和懒加载路由。 */
import {createApp} from 'vue';
import {createPinia} from 'pinia';
import App from './App.vue';
import {router} from './router';
import './styles/tokens.css';
import './styles/app.css';

createApp(App).use(createPinia()).use(router).mount('#app');

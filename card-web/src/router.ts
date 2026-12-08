/** 唯一编辑页使用独立路由分包，分享hash与GPU调试参数在重定向时保留。 */
import {createRouter, createWebHistory} from 'vue-router';

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {path: '/', name: 'editor', component: () => import('./views/CardEditor.vue')},
    {path: '/:pathMatch(.*)*', redirect: to => ({path: '/', query: to.query, hash: to.hash})},
  ],
});

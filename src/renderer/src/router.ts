import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from './views/HomeView.vue'
import LauncherView from './views/LauncherView.vue'
import SessionView from './views/SessionView.vue'
import SessionsView from './views/SessionsView.vue'
import SettingsView from './views/SettingsView.vue'
import WorkspaceView from './views/WorkspaceView.vue'
import WorkspacesView from './views/WorkspacesView.vue'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: '/',
      name: 'home',
      component: HomeView
    },
    {
      path: '/workspaces',
      name: 'workspaces',
      component: WorkspacesView
    },
    {
      path: '/workspaces/:id',
      name: 'workspace',
      component: WorkspaceView,
      props: true
    },
    {
      path: '/sessions',
      name: 'sessions',
      component: SessionsView
    },
    {
      path: '/sessions/:id',
      name: 'session',
      component: SessionView,
      props: true
    },
    {
      path: '/settings',
      name: 'settings',
      component: SettingsView
    },
    {
      path: '/launcher',
      name: 'launcher',
      component: LauncherView
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/'
    }
  ]
})

export default router

import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { EDITOR_MUTEX_CLIENT, HttpEditorMutex } from './services/editor-mutex-client';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    { provide: EDITOR_MUTEX_CLIENT, useClass: HttpEditorMutex },
  ]
};

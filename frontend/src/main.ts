import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from './app/app.component';
import { appConfig } from './app/app.config';
import { environment } from './environments/environment';

document.title = environment.appName;

bootstrapApplication(AppComponent, appConfig)
  .catch(console.error);
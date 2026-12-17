import { Routes } from '@angular/router';
import { HomeComponent } from './pages/home/home.component';
import { TableComponent } from './pages/table/table.component';
import { OfflineComponent } from './pages/offline/offline.component';

export const routes: Routes = [
  { path: '', component: HomeComponent },
  { path: 'table/:gameId', component: TableComponent },
  { path: 'offline', component: OfflineComponent },
  { path: '**', redirectTo: '' }
];

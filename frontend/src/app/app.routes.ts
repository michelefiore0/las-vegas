import { Routes } from '@angular/router';
import { HomeComponent } from './pages/home/home.component';
import { TableComponent } from './pages/table/table.component';

export const routes: Routes = [
  { path: '', component: HomeComponent },
  { path: 'table/:gameId', component: TableComponent },
  { path: '**', redirectTo: '' }
];

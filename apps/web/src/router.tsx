import { createBrowserRouter, Navigate } from 'react-router';
import { AppShell } from './components/AppShell';
import { ComposePage } from './pages/ComposePage';
import { DetailPage } from './pages/DetailPage';
import { Home } from './pages/Home';
import { LoginPage } from './pages/LoginPage';
import { MailboxPage } from './pages/MailboxPage';
import { SearchPage } from './pages/SearchPage';

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/', element: <Home /> },
  {
    element: <AppShell />,
    children: [
      { path: '/scheduled', element: <MailboxPage tab="scheduled" /> },
      { path: '/sent', element: <MailboxPage tab="sent" /> },
      { path: '/search', element: <SearchPage /> },
      { path: '/emails/:id', element: <DetailPage /> },
      { path: '/compose', element: <ComposePage /> },
    ],
  },
  { path: '*', element: <Navigate to="/scheduled" replace /> },
]);

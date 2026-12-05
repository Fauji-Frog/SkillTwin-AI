import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Sidebar from './components/Sidebar';
import Navbar from './components/Navbar';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import MySkills from './pages/MySkills';
import Evidence from './pages/Evidence';
import JobCirculars from './pages/JobCirculars';
import GapReports from './pages/GapReports';
import Profile from './pages/Profile';
import LearningPath from './pages/LearningPath';
import Assessments from './pages/Assessments';
import SkillCoach from './pages/SkillCoach';
import Admin from './pages/Admin';
import ProtectedRoute from './components/ProtectedRoute';

function ProtectedLayout() {
  const { user, loading } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0F14] flex flex-col items-center justify-center text-slate-400 gap-3">
        <div className="w-8 h-8 border-2 border-[#A3E635] border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-mono uppercase tracking-wider text-slate-500">
          Loading SkillTwin AI Workspace...
        </span>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="min-h-screen bg-[#0B0F14] flex text-slate-100">
      {/* Sidebar */}
      <Sidebar mobileOpen={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <Navbar onMenuToggle={() => setMobileMenuOpen((prev) => !prev)} />
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">
          <Routes>
            <Route
              path="/"
              element={user.role === 'admin' ? <Navigate to="/admin" replace /> : <Dashboard />}
            />
            <Route element={<ProtectedRoute allowedRoles={['student']} />}>
              <Route path="/skills" element={<MySkills />} />
              <Route path="/evidence" element={<Evidence />} />
              <Route path="/jobs" element={<JobCirculars />} />
              <Route path="/reports" element={<GapReports />} />
              <Route path="/learning-path" element={<LearningPath />} />
              <Route path="/assessments" element={<Assessments />} />
              <Route path="/coach" element={<SkillCoach />} />
              <Route path="/profile" element={<Profile />} />
            </Route>
            <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
              <Route path="/admin" element={<Admin />} />
            </Route>
            <Route path="*" element={<Navigate to={user.role === 'admin' ? '/admin' : '/'} replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

function PublicRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0F14] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-[#A3E635] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (user) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/'} replace />;
  }

  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicRoute>
                <Login />
              </PublicRoute>
            }
          />
          <Route
            path="/register"
            element={
              <PublicRoute>
                <Register />
              </PublicRoute>
            }
          />
          <Route path="/*" element={<ProtectedLayout />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

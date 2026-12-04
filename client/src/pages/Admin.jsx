import React, { useEffect, useState } from 'react';
import {
  Users,
  BookOpen,
  HelpCircle,
  Settings as SettingsIcon,
  Plus,
  Pencil,
  Trash2,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ExternalLink
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
const RESOURCE_TYPES = ['documentation', 'tutorial', 'video', 'course', 'practice'];

const emptyResourceForm = {
  skillName: '',
  level: 'Beginner',
  title: '',
  url: 'https://',
  type: 'documentation',
  description: '',
  practiceTask: '',
  isActive: true
};

const emptyQuestionForm = {
  assessmentId: '',
  skillName: '',
  text: '',
  options: ['', '', '', ''],
  correctIndex: 0,
  explanation: '',
  points: 1
};

const emptySettingForm = {
  key: '',
  value: '',
  description: ''
};

export default function Admin() {
  const { user: currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState('users');

  const [users, setUsers] = useState([]);
  const [resources, setResources] = useState([]);
  const [assessments, setAssessments] = useState([]);
  const [settings, setSettings] = useState([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Resource form state
  const [showResourceForm, setShowResourceForm] = useState(false);
  const [editingResourceId, setEditingResourceId] = useState(null);
  const [resourceForm, setResourceForm] = useState(emptyResourceForm);

  // Question form state
  const [selectedSkillFilter, setSelectedSkillFilter] = useState('ALL');
  const [showQuestionForm, setShowQuestionForm] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState(null); // { assessmentId, questionId }
  const [questionForm, setQuestionForm] = useState(emptyQuestionForm);

  // Settings form state
  const [showSettingForm, setShowSettingForm] = useState(false);
  const [settingForm, setSettingForm] = useState(emptySettingForm);

  // Shared delete confirmation modal state
  const [confirmDelete, setConfirmDelete] = useState(null);
  // { type: 'resource' | 'question', label: string, payload: any }

  useEffect(() => {
    fetchTabData(activeTab);
  }, [activeTab]);

  async function fetchTabData(tab) {
    setLoading(true);
    setError('');
    try {
      if (tab === 'users') {
        const res = await api.get('/admin/users');
        setUsers(res.data || []);
      } else if (tab === 'resources') {
        const res = await api.get('/admin/resources');
        setResources(res.data || []);
      } else if (tab === 'quizzes') {
        const res = await api.get('/admin/assessments');
        setAssessments(res.data || []);
      } else if (tab === 'settings') {
        const res = await api.get('/admin/settings');
        setSettings(res.data || []);
      }
    } catch (err) {
      setError(err.message || 'Failed to load admin data.');
    } finally {
      setLoading(false);
    }
  }

  function flashSuccess(msg) {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 3500);
  }

  // ==========================================
  // Users Actions
  // ==========================================
  async function handleToggleRole(u) {
    setError('');
    setSaving(true);
    const nextRole = u.role === 'admin' ? 'student' : 'admin';
    try {
      const res = await api.patch(`/admin/users/${u.id}`, { role: nextRole });
      setUsers((prev) => prev.map((item) => (item.id === u.id ? res.data : item)));
      flashSuccess(`Updated ${u.email} role to ${nextRole}.`);
    } catch (err) {
      setError(err.message || 'Failed to update user role.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(u) {
    setError('');
    setSaving(true);
    const nextActive = !u.isActive;
    try {
      const res = await api.patch(`/admin/users/${u.id}`, { isActive: nextActive });
      setUsers((prev) => prev.map((item) => (item.id === u.id ? res.data : item)));
      flashSuccess(`${u.email} is now ${nextActive ? 'active' : 'disabled'}.`);
    } catch (err) {
      setError(err.message || 'Failed to update user status.');
    } finally {
      setSaving(false);
    }
  }

  // ==========================================
  // Resources Actions
  // ==========================================
  function openCreateResource() {
    setEditingResourceId(null);
    setResourceForm(emptyResourceForm);
    setShowResourceForm(true);
    setError('');
  }

  function openEditResource(resItem) {
    setEditingResourceId(resItem.id || resItem._id);
    setResourceForm({
      skillName: resItem.skillName || '',
      level: resItem.level || 'Beginner',
      title: resItem.title || '',
      url: resItem.url || 'https://',
      type: resItem.type || 'documentation',
      description: resItem.description || '',
      practiceTask: resItem.practiceTask || '',
      isActive: resItem.isActive !== false
    });
    setShowResourceForm(true);
    setError('');
  }

  async function handleSaveResource(e) {
    e.preventDefault();
    setError('');
    if (!resourceForm.url.trim().startsWith('https://')) {
      setError('Resource URL must start with https://');
      return;
    }
    setSaving(true);
    try {
      if (editingResourceId) {
        const res = await api.put(`/admin/resources/${editingResourceId}`, resourceForm);
        setResources((prev) =>
          prev.map((r) => ((r.id || r._id) === editingResourceId ? res.data : r))
        );
        flashSuccess('Learning resource updated.');
      } else {
        const res = await api.post('/admin/resources', resourceForm);
        setResources((prev) => [...prev, res.data]);
        flashSuccess('Learning resource created.');
      }
      setShowResourceForm(false);
    } catch (err) {
      setError(err.message || 'Failed to save learning resource.');
    } finally {
      setSaving(false);
    }
  }

  // ==========================================
  // Quiz Questions Actions
  // ==========================================
  function openCreateQuestion() {
    setEditingQuestion(null);
    setQuestionForm({
      ...emptyQuestionForm,
      skillName: selectedSkillFilter !== 'ALL' ? selectedSkillFilter : ''
    });
    setShowQuestionForm(true);
    setError('');
  }

  function openEditQuestion(assessment, q) {
    const aId = assessment.id || assessment._id;
    const qId = q.id || q._id;
    setEditingQuestion({ assessmentId: aId, questionId: qId });
    setQuestionForm({
      assessmentId: aId,
      skillName: assessment.skillName,
      text: q.text || '',
      options: q.options?.length ? [...q.options] : ['', '', '', ''],
      correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
      explanation: q.explanation || '',
      points: q.points || 1
    });
    setShowQuestionForm(true);
    setError('');
  }

  async function handleSaveQuestion(e) {
    e.preventDefault();
    setError('');
    const cleanOptions = questionForm.options.map((o) => o.trim()).filter(Boolean);
    if (cleanOptions.length < 2) {
      setError('Please provide at least 2 non-empty answer options.');
      return;
    }
    if (questionForm.correctIndex < 0 || questionForm.correctIndex >= cleanOptions.length) {
      setError('Selected correct answer index is out of range for the non-empty options.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        skillName: questionForm.skillName.trim(),
        text: questionForm.text.trim(),
        options: cleanOptions,
        correctIndex: Number(questionForm.correctIndex),
        explanation: questionForm.explanation.trim(),
        points: Number(questionForm.points) || 1
      };

      if (editingQuestion) {
        const res = await api.put(
          `/admin/assessments/${editingQuestion.assessmentId}/questions/${editingQuestion.questionId}`,
          payload
        );
        setAssessments((prev) =>
          prev.map((a) => ((a.id || a._id) === editingQuestion.assessmentId ? res.data : a))
        );
        flashSuccess('Quiz question updated.');
      } else {
        const res = await api.post('/admin/assessments', payload);
        const updatedId = res.data.id || res.data._id;
        setAssessments((prev) => {
          const exists = prev.some((a) => (a.id || a._id) === updatedId);
          return exists
            ? prev.map((a) => ((a.id || a._id) === updatedId ? res.data : a))
            : [...prev, res.data];
        });
        flashSuccess('Quiz question added.');
      }
      setShowQuestionForm(false);
    } catch (err) {
      setError(err.message || 'Failed to save quiz question.');
    } finally {
      setSaving(false);
    }
  }

  // ==========================================
  // Settings Actions
  // ==========================================
  function openEditSetting(s) {
    setSettingForm({
      key: s?.key || '',
      value: s?.value !== undefined ? (typeof s.value === 'string' ? s.value : JSON.stringify(s.value)) : '',
      description: s?.description || ''
    });
    setShowSettingForm(true);
    setError('');
  }

  async function handleSaveSetting(e) {
    e.preventDefault();
    setError('');
    if (!settingForm.key.trim()) {
      setError('Setting key is required.');
      return;
    }
    setSaving(true);
    try {
      let parsedValue = settingForm.value;
      const trimmed = String(settingForm.value).trim();
      if (trimmed === 'true') parsedValue = true;
      else if (trimmed === 'false') parsedValue = false;
      else if (trimmed !== '' && !Number.isNaN(Number(trimmed))) parsedValue = Number(trimmed);

      const res = await api.put('/admin/settings', {
        key: settingForm.key.trim(),
        value: parsedValue,
        description: settingForm.description.trim()
      });
      setSettings((prev) => {
        const idx = prev.findIndex((item) => item.key === res.data.key);
        if (idx === -1) return [...prev, res.data];
        return prev.map((item) => (item.key === res.data.key ? res.data : item));
      });
      setShowSettingForm(false);
      flashSuccess(`Setting "${res.data.key}" saved.`);
    } catch (err) {
      setError(err.message || 'Failed to save setting.');
    } finally {
      setSaving(false);
    }
  }

  // ==========================================
  // Confirmed Deletion Handler
  // ==========================================
  async function executeConfirmedDelete() {
    if (!confirmDelete) return;
    setError('');
    setSaving(true);
    try {
      if (confirmDelete.type === 'resource') {
        const id = confirmDelete.payload.id || confirmDelete.payload._id;
        await api.delete(`/admin/resources/${id}`);
        setResources((prev) => prev.filter((r) => (r.id || r._id) !== id));
        flashSuccess('Learning resource deleted.');
      } else if (confirmDelete.type === 'question') {
        const { assessmentId, questionId } = confirmDelete.payload;
        const res = await api.delete(`/admin/assessments/${assessmentId}/questions/${questionId}`);
        setAssessments((prev) =>
          prev.map((a) => ((a.id || a._id) === assessmentId ? res.data : a))
        );
        flashSuccess('Quiz question deleted.');
      }
      setConfirmDelete(null);
    } catch (err) {
      setError(err.message || 'Delete operation failed.');
    } finally {
      setSaving(false);
    }
  }

  const tabs = [
    { id: 'users', label: 'Users', icon: Users },
    { id: 'resources', label: 'Learning Resources', icon: BookOpen },
    { id: 'quizzes', label: 'Quiz Questions', icon: HelpCircle },
    { id: 'settings', label: 'Settings', icon: SettingsIcon }
  ];

  const flattenedQuestions = assessments.flatMap((a) =>
    (a.questions || []).map((q) => ({ assessment: a, question: q }))
  );
  const filteredQuestions =
    selectedSkillFilter === 'ALL'
      ? flattenedQuestions
      : flattenedQuestions.filter((item) => item.assessment.skillName === selectedSkillFilter);

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header & Privacy Boundary Notice */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">System Administration</h1>
          <p className="text-sm text-slate-400 mt-1">
            Manage platform accounts, curated learning resources, quiz questions, and system settings.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#121822] border border-[#1E293B] text-xs text-slate-300">
          <ShieldAlert className="w-4 h-4 text-[#A3E635] shrink-0" />
          <span>Privacy Enforced: Student evidence, reports, and circulars remain private.</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#1E293B] pb-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                setError('');
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                isActive
                  ? 'bg-[#A3E635] text-black shadow-[0_0_12px_rgba(163,230,53,0.25)]'
                  : 'bg-[#121822] text-slate-300 border border-[#1E293B] hover:border-slate-600'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Feedback Alerts */}
      {error && (
        <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Content */}
      {loading ? (
        <div className="p-12 bg-[#121822] border border-[#1E293B] rounded-xl flex justify-center">
          <div className="w-7 h-7 border-2 border-[#A3E635] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <>
          {/* USERS TAB */}
          {activeTab === 'users' && (
            <div className="bg-[#121822] border border-[#1E293B] rounded-xl overflow-hidden">
              <div className="p-4 border-b border-[#1E293B] flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">Registered Users ({users.length})</h2>
              </div>
              {users.length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-sm">No users found.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#0B0F14] text-xs uppercase text-slate-400 border-b border-[#1E293B]">
                      <tr>
                        <th className="px-4 py-3">Name</th>
                        <th className="px-4 py-3">Email</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E293B]">
                      {users.map((u) => {
                        const isSelf = u.id === currentUser?.id;
                        return (
                          <tr key={u.id} className="hover:bg-[#161E29]/60">
                            <td className="px-4 py-3 font-medium text-white">
                              {u.name}
                              {isSelf && (
                                <span className="ml-2 text-[10px] px-2 py-0.5 rounded bg-[#A3E635]/15 text-[#A3E635] border border-[#A3E635]/30">
                                  You
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-300 font-mono text-xs">{u.email}</td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${
                                  u.role === 'admin'
                                    ? 'bg-purple-500/15 text-purple-300 border border-purple-500/30'
                                    : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                                }`}
                              >
                                {u.role}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              {u.isActive ? (
                                <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Active
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs text-red-400">
                                  <XCircle className="w-3.5 h-3.5" /> Disabled
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right space-x-2">
                              <button
                                disabled={saving || isSelf}
                                onClick={() => handleToggleRole(u)}
                                title={isSelf ? 'Cannot change your own role' : 'Toggle role'}
                                className="px-2.5 py-1 rounded text-xs font-medium border border-[#1E293B] bg-[#0B0F14] text-slate-200 hover:border-slate-500 disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                Make {u.role === 'admin' ? 'Student' : 'Admin'}
                              </button>
                              <button
                                disabled={saving || isSelf}
                                onClick={() => handleToggleActive(u)}
                                title={isSelf ? 'Cannot disable your own account' : 'Toggle status'}
                                className={`px-2.5 py-1 rounded text-xs font-medium border disabled:opacity-40 disabled:cursor-not-allowed ${
                                  u.isActive
                                    ? 'border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                                    : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                }`}
                              >
                                {u.isActive ? 'Disable' : 'Activate'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* RESOURCES TAB */}
          {activeTab === 'resources' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">
                  Curated Learning Resources ({resources.length})
                </h2>
                <button
                  onClick={openCreateResource}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#A3E635] text-black text-sm font-semibold hover:bg-[#b5f04d]"
                >
                  <Plus className="w-4 h-4" /> Add Resource
                </button>
              </div>

              {showResourceForm && (
                <form
                  onSubmit={handleSaveResource}
                  className="bg-[#121822] border border-[#1E293B] rounded-xl p-5 space-y-4"
                >
                  <h3 className="text-sm font-semibold text-white">
                    {editingResourceId ? 'Edit Learning Resource' : 'New Learning Resource'}
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Skill Name *</label>
                      <input
                        type="text"
                        required
                        value={resourceForm.skillName}
                        onChange={(e) => setResourceForm({ ...resourceForm, skillName: e.target.value })}
                        placeholder="e.g. Docker"
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Level *</label>
                      <select
                        value={resourceForm.level}
                        onChange={(e) => setResourceForm({ ...resourceForm, level: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                      >
                        {LEVELS.map((lvl) => (
                          <option key={lvl} value={lvl}>
                            {lvl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Type</label>
                      <select
                        value={resourceForm.type}
                        onChange={(e) => setResourceForm({ ...resourceForm, type: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                      >
                        {RESOURCE_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Title *</label>
                      <input
                        type="text"
                        required
                        value={resourceForm.title}
                        onChange={(e) => setResourceForm({ ...resourceForm, title: e.target.value })}
                        placeholder="e.g. Official Docker Docs"
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">HTTPS URL *</label>
                      <input
                        type="url"
                        required
                        value={resourceForm.url}
                        onChange={(e) => setResourceForm({ ...resourceForm, url: e.target.value })}
                        placeholder="https://docs.docker.com/get-started/"
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Description</label>
                      <input
                        type="text"
                        value={resourceForm.description}
                        onChange={(e) => setResourceForm({ ...resourceForm, description: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Practice Task</label>
                      <input
                        type="text"
                        value={resourceForm.practiceTask}
                        onChange={(e) => setResourceForm({ ...resourceForm, practiceTask: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowResourceForm(false)}
                      className="px-4 py-2 rounded-lg border border-[#1E293B] text-slate-300 text-sm"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-4 py-2 rounded-lg bg-[#A3E635] text-black text-sm font-semibold disabled:opacity-50"
                    >
                      {saving ? 'Saving...' : 'Save Resource'}
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-[#121822] border border-[#1E293B] rounded-xl overflow-hidden">
                {resources.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 text-sm">
                    No curated learning resources yet. Click "Add Resource" to create one.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#0B0F14] text-xs uppercase text-slate-400 border-b border-[#1E293B]">
                        <tr>
                          <th className="px-4 py-3">Skill</th>
                          <th className="px-4 py-3">Level</th>
                          <th className="px-4 py-3">Title</th>
                          <th className="px-4 py-3">URL</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E293B]">
                        {resources.map((r) => (
                          <tr key={r.id || r._id} className="hover:bg-[#161E29]/60">
                            <td className="px-4 py-3 font-medium text-white">{r.skillName}</td>
                            <td className="px-4 py-3 text-slate-300 text-xs">{r.level}</td>
                            <td className="px-4 py-3 text-slate-200">{r.title}</td>
                            <td className="px-4 py-3 text-xs">
                              <a
                                href={r.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[#A3E635] hover:underline truncate max-w-[240px]"
                              >
                                {r.url}
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            </td>
                            <td className="px-4 py-3 text-right space-x-2">
                              <button
                                onClick={() => openEditResource(r)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs border border-[#1E293B] text-slate-200 hover:border-slate-500"
                              >
                                <Pencil className="w-3 h-3" /> Edit
                              </button>
                              <button
                                onClick={() =>
                                  setConfirmDelete({
                                    type: 'resource',
                                    label: `${r.skillName} — ${r.title}`,
                                    payload: r
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs border border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                              >
                                <Trash2 className="w-3 h-3" /> Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* QUIZZES TAB */}
          {activeTab === 'quizzes' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-3">
                  <h2 className="text-base font-semibold text-white">
                    Quiz Questions ({filteredQuestions.length})
                  </h2>
                  <select
                    value={selectedSkillFilter}
                    onChange={(e) => setSelectedSkillFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-[#121822] border border-[#1E293B] text-xs text-slate-200"
                  >
                    <option value="ALL">All Skills</option>
                    {assessments.map((a) => (
                      <option key={a.id || a._id} value={a.skillName}>
                        {a.skillName} ({a.questions?.length || 0})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  onClick={openCreateQuestion}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#A3E635] text-black text-sm font-semibold hover:bg-[#b5f04d]"
                >
                  <Plus className="w-4 h-4" /> Add Question
                </button>
              </div>

              {showQuestionForm && (
                <form
                  onSubmit={handleSaveQuestion}
                  className="bg-[#121822] border border-[#1E293B] rounded-xl p-5 space-y-4"
                >
                  <h3 className="text-sm font-semibold text-white">
                    {editingQuestion ? 'Edit Quiz Question' : 'Add Quiz Question'}
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Skill Name *</label>
                      <input
                        type="text"
                        required
                        disabled={Boolean(editingQuestion)}
                        value={questionForm.skillName}
                        onChange={(e) => setQuestionForm({ ...questionForm, skillName: e.target.value })}
                        placeholder="e.g. JavaScript"
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Correct Option *</label>
                      <select
                        value={questionForm.correctIndex}
                        onChange={(e) =>
                          setQuestionForm({ ...questionForm, correctIndex: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                      >
                        {questionForm.options.map((opt, idx) => (
                          <option key={idx} value={idx}>
                            Option {idx + 1}: {opt ? opt.slice(0, 40) : '(empty)'}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Question Prompt *</label>
                    <textarea
                      rows={2}
                      required
                      value={questionForm.text}
                      onChange={(e) => setQuestionForm({ ...questionForm, text: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {questionForm.options.map((opt, idx) => (
                      <div key={idx}>
                        <label className="block text-xs text-slate-400 mb-1">
                          Option {idx + 1} {idx < 2 ? '*' : ''}
                        </label>
                        <input
                          type="text"
                          required={idx < 2}
                          value={opt}
                          onChange={(e) => {
                            const updated = [...questionForm.options];
                            updated[idx] = e.target.value;
                            setQuestionForm({ ...questionForm, options: updated });
                          }}
                          className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                        />
                      </div>
                    ))}
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Explanation</label>
                    <input
                      type="text"
                      value={questionForm.explanation}
                      onChange={(e) => setQuestionForm({ ...questionForm, explanation: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowQuestionForm(false)}
                      className="px-4 py-2 rounded-lg border border-[#1E293B] text-slate-300 text-sm"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-4 py-2 rounded-lg bg-[#A3E635] text-black text-sm font-semibold disabled:opacity-50"
                    >
                      {saving ? 'Saving...' : 'Save Question'}
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-[#121822] border border-[#1E293B] rounded-xl overflow-hidden">
                {filteredQuestions.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 text-sm">
                    No quiz questions match this filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#0B0F14] text-xs uppercase text-slate-400 border-b border-[#1E293B]">
                        <tr>
                          <th className="px-4 py-3">Skill</th>
                          <th className="px-4 py-3">Question</th>
                          <th className="px-4 py-3">Correct Answer</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E293B]">
                        {filteredQuestions.map(({ assessment, question }) => {
                          const aId = assessment.id || assessment._id;
                          const qId = question.id || question._id;
                          return (
                            <tr key={`${aId}-${qId}`} className="hover:bg-[#161E29]/60">
                              <td className="px-4 py-3 font-medium text-white whitespace-nowrap">
                                {assessment.skillName}
                              </td>
                              <td className="px-4 py-3 text-slate-200 max-w-md">{question.text}</td>
                              <td className="px-4 py-3 text-xs text-[#A3E635]">
                                {question.options?.[question.correctIndex] || '—'}
                              </td>
                              <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                                <button
                                  onClick={() => openEditQuestion(assessment, question)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs border border-[#1E293B] text-slate-200 hover:border-slate-500"
                                >
                                  <Pencil className="w-3 h-3" /> Edit
                                </button>
                                <button
                                  onClick={() =>
                                    setConfirmDelete({
                                      type: 'question',
                                      label: `${assessment.skillName}: "${question.text.slice(0, 60)}"`,
                                      payload: { assessmentId: aId, questionId: qId }
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs border border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                                >
                                  <Trash2 className="w-3 h-3" /> Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SETTINGS TAB */}
          {activeTab === 'settings' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">System Settings ({settings.length})</h2>
                <button
                  onClick={() => openEditSetting(null)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#A3E635] text-black text-sm font-semibold hover:bg-[#b5f04d]"
                >
                  <Plus className="w-4 h-4" /> Set Key
                </button>
              </div>

              {showSettingForm && (
                <form
                  onSubmit={handleSaveSetting}
                  className="bg-[#121822] border border-[#1E293B] rounded-xl p-5 space-y-4"
                >
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Key *</label>
                      <input
                        type="text"
                        required
                        value={settingForm.key}
                        onChange={(e) => setSettingForm({ ...settingForm, key: e.target.value })}
                        placeholder="e.g. maxUploadMb"
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Value *</label>
                      <input
                        type="text"
                        required
                        value={settingForm.value}
                        onChange={(e) => setSettingForm({ ...settingForm, value: e.target.value })}
                        placeholder="e.g. 10 or true"
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Description</label>
                      <input
                        type="text"
                        value={settingForm.description}
                        onChange={(e) => setSettingForm({ ...settingForm, description: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-[#0B0F14] border border-[#1E293B] text-white text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSettingForm(false)}
                      className="px-4 py-2 rounded-lg border border-[#1E293B] text-slate-300 text-sm"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-4 py-2 rounded-lg bg-[#A3E635] text-black text-sm font-semibold disabled:opacity-50"
                    >
                      {saving ? 'Saving...' : 'Save Setting'}
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-[#121822] border border-[#1E293B] rounded-xl overflow-hidden">
                {settings.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 text-sm">
                    No custom settings configured yet. Click "Set Key" to add one.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#0B0F14] text-xs uppercase text-slate-400 border-b border-[#1E293B]">
                        <tr>
                          <th className="px-4 py-3">Key</th>
                          <th className="px-4 py-3">Value</th>
                          <th className="px-4 py-3">Description</th>
                          <th className="px-4 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E293B]">
                        {settings.map((s) => (
                          <tr key={s.key} className="hover:bg-[#161E29]/60">
                            <td className="px-4 py-3 font-mono text-xs text-white">{s.key}</td>
                            <td className="px-4 py-3 font-mono text-xs text-[#A3E635]">
                              {String(s.value)}
                            </td>
                            <td className="px-4 py-3 text-slate-300 text-xs">{s.description || '—'}</td>
                            <td className="px-4 py-3 text-right">
                              <button
                                onClick={() => openEditSetting(s)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs border border-[#1E293B] text-slate-200 hover:border-slate-500"
                              >
                                <Pencil className="w-3 h-3" /> Edit
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Confirm Delete Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-[#121822] border border-[#1E293B] rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-base font-semibold text-white">Confirm Deletion</h3>
            </div>
            <p className="text-sm text-slate-300">
              Are you sure you want to permanently delete{' '}
              <span className="font-semibold text-white">{confirmDelete.label}</span>?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-lg border border-[#1E293B] text-slate-300 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={executeConfirmedDelete}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-semibold disabled:opacity-50"
              >
                {saving ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

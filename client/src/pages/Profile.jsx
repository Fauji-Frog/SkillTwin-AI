import React, { useState, useEffect } from 'react';
import {
  User,
  Mail,
  Hash,
  BookOpen,
  GraduationCap,
  Check,
  AlertCircle,
  Save,
  Briefcase,
  Plus,
  Pencil,
  Trash2,
  Calendar,
  Clock,
  X,
  FileDown,
  FolderGit2
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { eligibilityApi } from '../api/eligibilityApi';
import {
  MAJOR_SUGGESTIONS,
  DEGREE_LEVEL_OPTIONS,
  EXPERIENCE_TYPE_OPTIONS,
  computeExperienceMonthsClient,
  formatExperienceDuration
} from '../mocks/eligibilityMock';

const EMPTY_EXP_FORM = {
  title: '',
  organization: '',
  type: 'internship',
  startDate: '',
  endDate: '',
  isCurrent: false,
  description: ''
};

function toDateInputValue(isoOrDate) {
  if (!isoOrDate) return '';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function formatDisplayDate(isoOrDate) {
  if (!isoOrDate) return '';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export default function Profile() {
  const { user, refreshUser } = useAuth();

  const [studentId, setStudentId] = useState('');
  const [department, setDepartment] = useState('');
  const [batch, setBatch] = useState('');
  const [section, setSection] = useState('');
  const [careerInterests, setCareerInterests] = useState('');
  const [major, setMajor] = useState('');
  const [degreeLevel, setDegreeLevel] = useState('');
  const [degreeProgram, setDegreeProgram] = useState('');
  const [summary, setSummary] = useState('');
  const [projects, setProjects] = useState([]);
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [newProjectDescription, setNewProjectDescription] = useState('');
  const [downloadingResume, setDownloadingResume] = useState(false);

  const [experience, setExperience] = useState([]);
  const [totalExperienceMonths, setTotalExperienceMonths] = useState(0);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Experience form state
  const [showExpForm, setShowExpForm] = useState(false);
  const [editingExpId, setEditingExpId] = useState(null);
  const [expForm, setExpForm] = useState(EMPTY_EXP_FORM);
  const [expErrors, setExpErrors] = useState({});
  const [expSaving, setExpSaving] = useState(false);
  const [expDeletingId, setExpDeletingId] = useState(null);

  useEffect(() => {
    loadProfile();
  }, []);

  function applyProfileData(p) {
    if (!p) return;
    setStudentId(p.studentId || '');
    setDepartment(p.department || '');
    setBatch(p.batch || '');
    setSection(p.section || '');
    setMajor(p.major || '');
    setDegreeLevel(p.degreeLevel || '');
    setDegreeProgram(p.degreeProgram || '');
    setSummary(p.summary || '');
    setProjects(Array.isArray(p.projects) ? p.projects : []);
    if (Array.isArray(p.careerInterests)) {
      setCareerInterests(p.careerInterests.join(', '));
    } else {
      setCareerInterests(p.careerInterests || '');
    }
    const expList = Array.isArray(p.experience) ? p.experience : [];
    setExperience(expList);
    setTotalExperienceMonths(
      typeof p.totalExperienceMonths === 'number'
        ? p.totalExperienceMonths
        : computeExperienceMonthsClient(expList)
    );
  }

  async function loadProfile() {
    setLoading(true);
    try {
      const res = await eligibilityApi.getProfile();
      if (res.success && res.data) {
        applyProfileData(res.data.profile);
      }
    } catch (e) {
      console.warn('Could not load profile');
    } finally {
      setLoading(false);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');

    const interestsArray = careerInterests
      .split(',')
      .map((i) => i.trim())
      .filter(Boolean);

    try {
      const res = await eligibilityApi.updateProfile({
        studentId,
        department,
        batch,
        section,
        careerInterests: interestsArray,
        major,
        degreeLevel,
        degreeProgram,
        summary,
        projects
      });
      if (res.success) {
        applyProfileData(res.data);
        setSuccess('Profile updated successfully!');
        if (refreshUser && !eligibilityApi.isMockMode()) refreshUser();
      }
    } catch (err) {
      setError(err.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddProject() {
    const cleanTitle = newProjectTitle.trim();
    if (!cleanTitle) {
      setError('Project title is required.');
      return;
    }
    setError('');
    const nextProjects = [
      ...projects,
      { title: cleanTitle, description: newProjectDescription.trim() }
    ];
    setSaving(true);
    try {
      const res = await eligibilityApi.updateProfile({ projects: nextProjects });
      if (res.success) {
        applyProfileData(res.data);
        setNewProjectTitle('');
        setNewProjectDescription('');
        setSuccess('Project added to profile.');
      }
    } catch (err) {
      setError(err.message || 'Failed to add project.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteProject(indexToRemove) {
    setError('');
    const nextProjects = projects.filter((_, idx) => idx !== indexToRemove);
    setSaving(true);
    try {
      const res = await eligibilityApi.updateProfile({ projects: nextProjects });
      if (res.success) {
        applyProfileData(res.data);
        setSuccess('Project removed from profile.');
      }
    } catch (err) {
      setError(err.message || 'Failed to delete project.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadResume() {
    setDownloadingResume(true);
    setError('');
    try {
      const blob = await api.get('/resume', { responseType: 'blob' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'resume.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Failed to generate and download resume PDF.');
    } finally {
      setDownloadingResume(false);
    }
  }

  function openAddExperience() {
    setEditingExpId(null);
    setExpForm(EMPTY_EXP_FORM);
    setExpErrors({});
    setShowExpForm(true);
  }

  function openEditExperience(entry) {
    setEditingExpId(entry.id || entry._id);
    setExpForm({
      title: entry.title || '',
      organization: entry.organization || '',
      type: entry.type || 'project',
      startDate: toDateInputValue(entry.startDate),
      endDate: entry.isCurrent ? '' : toDateInputValue(entry.endDate),
      isCurrent: Boolean(entry.isCurrent),
      description: entry.description || ''
    });
    setExpErrors({});
    setShowExpForm(true);
  }

  function validateExpForm(form) {
    const errs = {};
    const todayStr = new Date().toISOString().slice(0, 10);

    if (!form.title || !form.title.trim()) {
      errs.title = 'Role or project title is required.';
    } else if (form.title.trim().length > 120) {
      errs.title = 'Title cannot exceed 120 characters.';
    }

    if (form.organization && form.organization.trim().length > 120) {
      errs.organization = 'Organization cannot exceed 120 characters.';
    }

    if (!form.startDate) {
      errs.startDate = 'Start date is required.';
    } else if (!form.isCurrent && form.startDate > todayStr) {
      errs.startDate = 'Start date cannot be in the future.';
    } else if (form.isCurrent && form.startDate > todayStr) {
      errs.startDate = 'Start date cannot be in the future.';
    }

    if (!form.isCurrent) {
      if (!form.endDate) {
        errs.endDate = 'Select an end date or check "Currently working here".';
      } else {
        if (form.startDate && form.endDate < form.startDate) {
          errs.endDate = 'End date cannot be earlier than start date.';
        } else if (form.endDate > todayStr) {
          errs.endDate = 'End date cannot be in the future.';
        }
      }
    }

    if (form.description && form.description.length > 500) {
      errs.description = 'Description cannot exceed 500 characters.';
    }

    return errs;
  }

  async function handleExpSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');

    const errs = validateExpForm(expForm);
    if (Object.keys(errs).length > 0) {
      setExpErrors(errs);
      return;
    }

    setExpSaving(true);
    setExpErrors({});

    const payload = {
      title: expForm.title.trim(),
      organization: expForm.organization.trim(),
      type: expForm.type,
      startDate: expForm.startDate,
      endDate: expForm.isCurrent ? null : expForm.endDate,
      isCurrent: expForm.isCurrent,
      description: expForm.description.trim()
    };

    try {
      const res = editingExpId
        ? await eligibilityApi.updateExperience(editingExpId, payload)
        : await eligibilityApi.addExperience(payload);

      if (res.success && res.data) {
        applyProfileData(res.data);
        setShowExpForm(false);
        setEditingExpId(null);
        setExpForm(EMPTY_EXP_FORM);
        setSuccess(editingExpId ? 'Experience entry updated.' : 'Experience entry added.');
      }
    } catch (err) {
      setExpErrors({ form: err.message || 'Could not save experience entry.' });
    } finally {
      setExpSaving(false);
    }
  }

  async function handleDeleteExperience(expId) {
    setExpDeletingId(expId);
    setError('');
    setSuccess('');

    try {
      const res = await eligibilityApi.deleteExperience(expId);
      if (res.success && res.data) {
        applyProfileData(res.data);
        setSuccess('Experience entry deleted.');
      }
    } catch (err) {
      setError(err.message || 'Failed to delete experience entry.');
    } finally {
      setExpDeletingId(null);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Student Profile</h1>
          <p className="text-xs text-slate-400 mt-1">
            Manage your academic major, degree, enrollment, and verified work or project experience.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          {eligibilityApi.isMockMode() && (
            <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-300">
              Mock API Mode Active
            </span>
          )}
          <button
            type="button"
            disabled={downloadingResume}
            onClick={handleDownloadResume}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#182619] border border-[#2E4A28] text-[#A3E635] text-xs font-bold hover:bg-[#233824] transition-colors disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>{downloadingResume ? 'Generating PDF...' : 'Download resume'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-3 rounded-xl bg-[#182619] border border-[#2E4A28] text-[#A3E635] text-xs flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Academic Profile Card */}
      <div className="bg-[#121822] border border-[#1E293B] rounded-2xl p-5 sm:p-8">
        <div className="flex items-center gap-4 mb-7 pb-6 border-b border-[#1E293B]">
          <div className="w-14 h-14 rounded-2xl bg-[#182619] border border-[#2E4A28] flex items-center justify-center text-xl font-black text-[#A3E635] shadow-[0_0_20px_rgba(163,230,53,0.2)] shrink-0">
            {user?.name ? user.name.slice(0, 2).toUpperCase() : 'ST'}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-white truncate">{user?.name || 'Student Name'}</h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#182619] text-[#A3E635] border border-[#2E4A28]">
                {user?.role?.toUpperCase() || 'STUDENT'}
              </span>
            </div>
            <div className="text-xs text-slate-400 flex items-center gap-1.5 mt-1 truncate">
              <Mail className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{user?.email || 'student@university.edu'}</span>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400">Loading profile details...</div>
        ) : (
          <form onSubmit={handleSave} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Major with suggestions */}
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Academic Major (Used for Job Eligibility Checks)
                </label>
                <div className="relative">
                  <GraduationCap className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    list="major-suggestions"
                    value={major}
                    onChange={(e) => setMajor(e.target.value)}
                    placeholder="e.g. Computer Science and Engineering (CSE), SWE, EEE"
                    className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white pl-9 pr-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
                  />
                  <datalist id="major-suggestions">
                    {MAJOR_SUGGESTIONS.map((item) => (
                      <option key={item.short} value={item.canonical}>
                        {item.short}
                      </option>
                    ))}
                  </datalist>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {MAJOR_SUGGESTIONS.slice(0, 6).map((item) => {
                    const active = major.trim().toLowerCase() === item.canonical.toLowerCase();
                    return (
                      <button
                        key={item.short}
                        type="button"
                        onClick={() => setMajor(item.canonical)}
                        className={`text-[10px] font-semibold px-2.5 py-1 rounded-lg border transition-colors ${
                          active
                            ? 'bg-[#182619] border-[#2E4A28] text-[#A3E635]'
                            : 'bg-[#0A0E13] border-[#1F2937] text-slate-400 hover:text-white hover:border-slate-600'
                        }`}
                      >
                        {item.short}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Degree Level */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Degree Level (Current or Completed)
                </label>
                <select
                  value={degreeLevel}
                  onChange={(e) => setDegreeLevel(e.target.value)}
                  className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white px-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
                >
                  <option value="">Select degree level</option>
                  {DEGREE_LEVEL_OPTIONS.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>

              {/* Degree Program */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Degree Program
                </label>
                <input
                  type="text"
                  value={degreeProgram}
                  onChange={(e) => setDegreeProgram(e.target.value)}
                  placeholder="e.g. B.Sc. in Software Engineering"
                  className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white px-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
                />
              </div>

              {/* Student ID */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  University Student ID
                </label>
                <div className="relative">
                  <Hash className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value)}
                    placeholder="e.g. 241-35-134"
                    className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white pl-9 pr-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
                  />
                </div>
              </div>

              {/* Department */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Academic Department
                </label>
                <div className="relative">
                  <BookOpen className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="e.g. Computer Science & Engineering"
                    className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white pl-9 pr-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
                  />
                </div>
              </div>

              {/* Batch */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Batch
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={batch}
                    onChange={(e) => setBatch(e.target.value)}
                    placeholder="e.g. 42-B1"
                    className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white pl-9 pr-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
                  />
                </div>
              </div>

              {/* Section */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Section
                </label>
                <input
                  type="text"
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  placeholder="e.g. B1"
                  className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white px-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
                />
              </div>
            </div>

            {/* Career Interests */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <span>Career Interests (Comma Separated)</span>
                <span className="text-[10px] text-slate-500">Used for customized job matching recommendations</span>
              </label>
              <input
                type="text"
                value={careerInterests}
                onChange={(e) => setCareerInterests(e.target.value)}
                placeholder="e.g. Full-Stack Development, Cloud Architecture, DevOps"
                className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-3 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
              />
            </div>

            {/* Professional Summary */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Professional Summary (Shown on Resume PDF)
              </label>
              <textarea
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Write a brief overview of your background, strengths, and career goals..."
                className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-3 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
              />
            </div>

            <div className="flex justify-end pt-3">
              <button
                type="submit"
                disabled={saving}
                className="w-full sm:w-auto py-2.5 px-6 rounded-xl bg-[#A3E635] text-black font-bold text-xs hover:bg-[#BEF264] transition-all flex items-center justify-center gap-2 shadow-[0_0_15px_rgba(163,230,53,0.3)] disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Profile Changes'}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Projects Section (for Resume PDF) */}
      <div className="bg-[#121822] border border-[#1E293B] rounded-2xl p-5 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#1E293B]">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <FolderGit2 className="w-4 h-4 text-[#A3E635]" />
              <span>Projects</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Highlight key software or research projects to include in your downloadable resume.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-[#0E1318] border border-[#1E293B] rounded-xl p-4">
          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1">Project Title *</label>
            <input
              type="text"
              value={newProjectTitle}
              onChange={(e) => setNewProjectTitle(e.target.value)}
              placeholder="e.g. SkillTwin Gap Analyzer"
              className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
            />
          </div>
          <div className="md:col-span-2 flex flex-col sm:flex-row gap-2 sm:items-end">
            <div className="flex-1">
              <label className="block text-[11px] font-medium text-slate-300 mb-1">Description</label>
              <input
                type="text"
                value={newProjectDescription}
                onChange={(e) => setNewProjectDescription(e.target.value)}
                placeholder="Tech stack, architecture, or measurable impact..."
                className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
              />
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={handleAddProject}
              className="px-4 py-2.5 rounded-xl bg-[#A3E635] text-black font-bold text-xs hover:bg-[#BEF264] inline-flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Project</span>
            </button>
          </div>
        </div>

        {projects.length === 0 ? (
          <div className="bg-[#0E1318] border border-dashed border-[#1E293B] rounded-xl p-5 text-center">
            <p className="text-xs text-slate-400">
              No projects added yet. Add a project above to display it on your PDF resume.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {projects.map((proj, idx) => (
              <div
                key={proj.id || proj._id || idx}
                className="bg-[#0E1318] border border-[#1E293B] rounded-xl p-4 flex items-start justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-sm font-bold text-white">{proj.title}</div>
                  {proj.description && (
                    <p className="text-xs text-slate-400 leading-relaxed">{proj.description}</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleDeleteProject(idx)}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300 hover:bg-rose-500/20 inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Delete</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Experience Section */}
      <div className="bg-[#121822] border border-[#1E293B] rounded-2xl p-5 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#1E293B]">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-[#A3E635]" />
              <span>Experience</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#A3E635]" />
              <span>
                Total computed experience:{' '}
                <strong className="text-white">{formatExperienceDuration(totalExperienceMonths)}</strong>
                <span className="text-slate-500"> (overlapping periods counted once)</span>
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={openAddExperience}
            className="w-full sm:w-auto py-2 px-4 rounded-xl bg-[#182619] border border-[#2E4A28] text-[#A3E635] hover:bg-[#233824] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add Experience</span>
          </button>
        </div>

        {/* Add / Edit Experience Inline Form */}
        {showExpForm && (
          <form
            onSubmit={handleExpSubmit}
            className="bg-[#0E1318] border border-[#2D3F54] rounded-xl p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                {editingExpId ? 'Edit Experience Entry' : 'Add New Experience Entry'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowExpForm(false);
                  setEditingExpId(null);
                  setExpErrors({});
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-[#1E293B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {expErrors.form && (
              <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{expErrors.form}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Role / Project Title <span className="text-[#A3E635]">*</span>
                </label>
                <input
                  type="text"
                  value={expForm.title}
                  onChange={(e) => setExpForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="e.g. Backend Engineering Intern"
                  className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white px-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
                />
                {expErrors.title && <p className="text-[11px] text-rose-400 mt-1">{expErrors.title}</p>}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Organization / Company
                </label>
                <input
                  type="text"
                  value={expForm.organization}
                  onChange={(e) => setExpForm((prev) => ({ ...prev, organization: e.target.value }))}
                  placeholder="e.g. BrainStation Tech"
                  className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white px-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
                />
                {expErrors.organization && (
                  <p className="text-[11px] text-rose-400 mt-1">{expErrors.organization}</p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Experience Type
                </label>
                <select
                  value={expForm.type}
                  onChange={(e) => setExpForm((prev) => ({ ...prev, type: e.target.value }))}
                  className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white px-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
                >
                  {EXPERIENCE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={expForm.isCurrent}
                    onChange={(e) =>
                      setExpForm((prev) => ({
                        ...prev,
                        isCurrent: e.target.checked,
                        endDate: e.target.checked ? '' : prev.endDate
                      }))
                    }
                    className="rounded border-[#1F2937] bg-[#0A0E13] text-[#A3E635] focus:ring-[#A3E635]"
                  />
                  <span>Currently working here</span>
                </label>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Start Date <span className="text-[#A3E635]">*</span>
                </label>
                <input
                  type="date"
                  value={expForm.startDate}
                  onChange={(e) => setExpForm((prev) => ({ ...prev, startDate: e.target.value }))}
                  className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white px-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
                />
                {expErrors.startDate && <p className="text-[11px] text-rose-400 mt-1">{expErrors.startDate}</p>}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  End Date {!expForm.isCurrent && <span className="text-[#A3E635]">*</span>}
                </label>
                <input
                  type="date"
                  disabled={expForm.isCurrent}
                  value={expForm.isCurrent ? '' : expForm.endDate}
                  onChange={(e) => setExpForm((prev) => ({ ...prev, endDate: e.target.value }))}
                  className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white px-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635] disabled:opacity-40"
                />
                {expErrors.endDate && <p className="text-[11px] text-rose-400 mt-1">{expErrors.endDate}</p>}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Short Description
              </label>
              <textarea
                rows={2}
                value={expForm.description}
                onChange={(e) => setExpForm((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="Briefly describe your responsibilities, tools, or outcomes..."
                className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
              />
              {expErrors.description && (
                <p className="text-[11px] text-rose-400 mt-1">{expErrors.description}</p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowExpForm(false);
                  setEditingExpId(null);
                  setExpErrors({});
                }}
                className="px-4 py-2 rounded-xl border border-[#1F2937] text-xs text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={expSaving}
                className="px-5 py-2 rounded-xl bg-[#A3E635] text-black font-bold text-xs hover:bg-[#BEF264] disabled:opacity-50"
              >
                {expSaving ? 'Saving...' : editingExpId ? 'Update Experience' : 'Save Experience'}
              </button>
            </div>
          </form>
        )}

        {/* Experience List */}
        {experience.length === 0 ? (
          <div className="bg-[#0E1318] border border-dashed border-[#1E293B] rounded-xl p-6 text-center">
            <p className="text-xs text-slate-400">
              No experience entries added yet. Add jobs, internships, freelance work, or real projects so job eligibility checks can evaluate your experience.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {experience.map((entry) => {
              const entryId = entry.id || entry._id;
              return (
                <div
                  key={entryId}
                  className="bg-[#0E1318] border border-[#1E293B] rounded-xl p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-white">{entry.title}</span>
                      <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-[#141B24] border border-[#202B38] text-[#A3E635]">
                        {entry.type}
                      </span>
                    </div>
                    <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                      {entry.organization && <span>{entry.organization}</span>}
                      <span className="text-slate-400 inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        <span>
                          {formatDisplayDate(entry.startDate)} &ndash;{' '}
                          {entry.isCurrent ? 'Present' : formatDisplayDate(entry.endDate)}
                        </span>
                      </span>
                    </div>
                    {entry.description && (
                      <p className="text-xs text-slate-400 leading-relaxed pt-1">{entry.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditExperience(entry)}
                      className="px-3 py-1.5 rounded-lg bg-[#141B24] border border-[#202B38] text-xs text-slate-300 hover:text-white hover:border-[#A3E635] inline-flex items-center gap-1 transition-colors"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={expDeletingId === entryId}
                      onClick={() => handleDeleteExperience(entryId)}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300 hover:bg-rose-500/20 inline-flex items-center gap-1 disabled:opacity-50 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{expDeletingId === entryId ? 'Deleting...' : 'Delete'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

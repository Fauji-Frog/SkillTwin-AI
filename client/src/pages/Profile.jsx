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
  Trash2,
  Calendar,
  Award
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

const DEGREE_OPTIONS = [
  { value: '', label: 'Select degree level (optional)' },
  { value: 'Diploma', label: 'Diploma' },
  { value: 'Bachelor', label: 'Bachelor' },
  { value: 'Master', label: 'Master' },
  { value: 'PhD', label: 'PhD' }
];

const EXPERIENCE_TYPES = [
  { value: 'job', label: 'Job' },
  { value: 'internship', label: 'Internship' },
  { value: 'freelance', label: 'Freelance' },
  { value: 'project', label: 'Project' }
];

function formatDateInput(dateVal) {
  if (!dateVal) return '';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function formatDisplayDate(dateVal) {
  if (!dateVal) return '';
  const d = new Date(dateVal);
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
  const [experience, setExperience] = useState([]);
  const [totalExperienceMonths, setTotalExperienceMonths] = useState(0);

  // New experience form state
  const [expTitle, setExpTitle] = useState('');
  const [expOrg, setExpOrg] = useState('');
  const [expType, setExpType] = useState('internship');
  const [expStartDate, setExpStartDate] = useState('');
  const [expEndDate, setExpEndDate] = useState('');
  const [expIsCurrent, setExpIsCurrent] = useState(false);
  const [expDescription, setExpDescription] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    loadProfile();
  }, []);

  async function loadProfile() {
    setLoading(true);
    try {
      const res = await api.get('/profile');
      if (res.success && res.data) {
        const p = res.data.profile;
        if (p) {
          setStudentId(p.studentId || '');
          setDepartment(p.department || '');
          setBatch(p.batch || '');
          setSection(p.section || '');
          setMajor(p.major || '');
          setDegreeLevel(p.degreeLevel || '');
          setDegreeProgram(p.degreeProgram || '');
          setExperience(Array.isArray(p.experience) ? p.experience : []);
          setTotalExperienceMonths(Number(p.totalExperienceMonths) || 0);
          if (Array.isArray(p.careerInterests)) {
            setCareerInterests(p.careerInterests.join(', '));
          } else {
            setCareerInterests(p.careerInterests || '');
          }
        }
      }
    } catch (e) {
      console.warn('Could not load profile');
    } finally {
      setLoading(false);
    }
  }

  async function persistProfile(nextExperience = experience) {
    setSaving(true);
    setError('');
    setSuccess('');

    const interestsArray = careerInterests
      .split(',')
      .map((i) => i.trim())
      .filter(Boolean);

    try {
      const res = await api.put('/profile', {
        studentId,
        department,
        batch,
        section,
        careerInterests: interestsArray,
        major,
        degreeLevel,
        degreeProgram,
        experience: nextExperience
      });
      if (res.success && res.data) {
        setExperience(Array.isArray(res.data.experience) ? res.data.experience : []);
        setTotalExperienceMonths(Number(res.data.totalExperienceMonths) || 0);
        setSuccess('Profile updated successfully!');
        if (refreshUser) refreshUser();
      }
    } catch (err) {
      setError(err.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    await persistProfile(experience);
  }

  async function handleAddExperience(e) {
    e.preventDefault();
    setError('');
    if (!expTitle.trim()) {
      setError('Please enter a title for the experience entry.');
      return;
    }
    if (!expStartDate) {
      setError('Please select a start date for the experience entry.');
      return;
    }
    if (!expIsCurrent && expEndDate && new Date(expEndDate) < new Date(expStartDate)) {
      setError('End date cannot be earlier than start date.');
      return;
    }

    const newEntry = {
      title: expTitle.trim(),
      organization: expOrg.trim(),
      type: expType,
      startDate: expStartDate,
      endDate: expIsCurrent ? null : (expEndDate || null),
      isCurrent: expIsCurrent,
      description: expDescription.trim()
    };

    const updated = [...experience, newEntry];
    setExpTitle('');
    setExpOrg('');
    setExpType('internship');
    setExpStartDate('');
    setExpEndDate('');
    setExpIsCurrent(false);
    setExpDescription('');
    await persistProfile(updated);
  }

  async function handleRemoveExperience(indexToRemove) {
    const updated = experience.filter((_, idx) => idx !== indexToRemove);
    await persistProfile(updated);
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">Student Profile</h1>
        <p className="text-xs text-slate-400 mt-1">
          Manage your academic enrollment, degree credentials, experience history, and career aspirations.
        </p>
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

      <div className="bg-[#121822] border border-[#1E293B] rounded-2xl p-6 sm:p-8">
        {/* Header Badge */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8 pb-6 border-b border-[#1E293B]">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#182619] border border-[#2E4A28] flex items-center justify-center text-xl font-black text-[#A3E635] shadow-[0_0_20px_rgba(163,230,53,0.2)]">
              {user?.name ? user.name.slice(0, 2).toUpperCase() : 'ST'}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-white">{user?.name || 'Student Name'}</h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#182619] text-[#A3E635] border border-[#2E4A28]">
                  {user?.role?.toUpperCase() || 'STUDENT'}
                </span>
              </div>
              <div className="text-xs text-slate-400 flex items-center gap-1.5 mt-1">
                <Mail className="w-3.5 h-3.5" />
                <span>{user?.email}</span>
              </div>
            </div>
          </div>

          <div className="bg-[#0E1318] border border-[#1E293B] rounded-xl px-4 py-2.5 text-right">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Total Verified Experience
            </div>
            <div className="text-base font-black text-[#A3E635]">
              {totalExperienceMonths} {totalExperienceMonths === 1 ? 'month' : 'months'}
            </div>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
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
                <GraduationCap className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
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

            {/* Major (Eligibility Check Field) */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Academic Major
              </label>
              <div className="relative">
                <Award className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  list="major-suggestions"
                  value={major}
                  onChange={(e) => setMajor(e.target.value)}
                  placeholder="e.g. Computer Science and Engineering"
                  className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white pl-9 pr-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
                />
                <datalist id="major-suggestions">
                  <option value="Computer Science and Engineering" />
                  <option value="Software Engineering" />
                  <option value="Information Technology" />
                  <option value="Electrical and Electronic Engineering" />
                  <option value="Data Science" />
                  <option value="Artificial Intelligence" />
                </datalist>
              </div>
            </div>

            {/* Degree Level (Eligibility Check Field) */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Degree Level (Current or Completed)
              </label>
              <select
                value={degreeLevel}
                onChange={(e) => setDegreeLevel(e.target.value)}
                className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white px-3 py-2.5 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
              >
                {DEGREE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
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
              className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-3 rounded-xl focus:outline-none focus:border-[#A3E635] transition-colors"
            />
          </div>

          {/* Career Interests */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center justify-between">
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

          <div className="flex justify-end pt-3">
            <button
              type="submit"
              disabled={saving}
              className="py-2.5 px-6 rounded-xl bg-[#A3E635] text-black font-bold text-xs hover:bg-[#BEF264] transition-all flex items-center gap-2 shadow-[0_0_15px_rgba(163,230,53,0.3)] disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Profile Changes'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Experience History Section */}
      <div className="bg-[#121822] border border-[#1E293B] rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#1E293B] pb-4">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-[#A3E635]" />
              <span>Experience History</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Jobs, internships, freelance work, and projects used for job eligibility checks. Overlapping dates are counted once.
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-[#A3E635] bg-[#182619] border border-[#2E4A28] px-3 py-1 rounded-full self-start sm:self-auto">
            {totalExperienceMonths} months total
          </span>
        </div>

        {/* Existing Experience Items */}
        {experience.length === 0 ? (
          <div className="bg-[#0E1318] border border-[#1E293B] rounded-xl p-6 text-center text-xs text-slate-400">
            No experience entries added yet. Add jobs, internships, freelance work, or projects below.
          </div>
        ) : (
          <div className="space-y-3">
            {experience.map((exp, idx) => (
              <div
                key={exp._id || exp.id || idx}
                className="bg-[#0E1318] border border-[#1E293B] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-white">{exp.title}</span>
                    {exp.organization && (
                      <span className="text-xs text-slate-400">@ {exp.organization}</span>
                    )}
                    <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-[#182619] border border-[#2E4A28] text-[#A3E635]">
                      {exp.type}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                    <Calendar className="w-3 h-3" />
                    <span>
                      {formatDisplayDate(exp.startDate)} — {exp.isCurrent ? 'Present' : formatDisplayDate(exp.endDate) || 'N/A'}
                    </span>
                  </div>
                  {exp.description && (
                    <p className="text-xs text-slate-400 mt-1">{exp.description}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleRemoveExperience(idx)}
                  disabled={saving}
                  className="p-2 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors self-end sm:self-center"
                  title="Remove experience entry"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Add Experience Form */}
        <form onSubmit={handleAddExperience} className="bg-[#0E1318] border border-[#1E293B] rounded-xl p-5 space-y-4">
          <div className="text-xs font-bold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#A3E635]" />
            <span>Add Experience Entry</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Role / Title <span className="text-[#A3E635]">*</span>
              </label>
              <input
                type="text"
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
                placeholder="e.g. Backend Intern"
                className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Organization / Company
              </label>
              <input
                type="text"
                value={expOrg}
                onChange={(e) => setExpOrg(e.target.value)}
                placeholder="e.g. TechCorp Ltd."
                className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Type
              </label>
              <select
                value={expType}
                onChange={(e) => setExpType(e.target.value)}
                className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
              >
                {EXPERIENCE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Start Date <span className="text-[#A3E635]">*</span>
              </label>
              <input
                type="date"
                value={formatDateInput(expStartDate) || expStartDate}
                onChange={(e) => setExpStartDate(e.target.value)}
                className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                End Date
              </label>
              <input
                type="date"
                value={expIsCurrent ? '' : (formatDateInput(expEndDate) || expEndDate)}
                onChange={(e) => setExpEndDate(e.target.value)}
                disabled={expIsCurrent}
                className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-2.5 rounded-xl focus:outline-none focus:border-[#A3E635] disabled:opacity-40"
              />
            </div>

            <div className="pt-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={expIsCurrent}
                  onChange={(e) => setExpIsCurrent(e.target.checked)}
                  className="rounded border-[#1F2937] bg-[#0A0E13] text-[#A3E635] focus:ring-[#A3E635]"
                />
                <span>Currently working here</span>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1">
              Description (Optional)
            </label>
            <input
              type="text"
              value={expDescription}
              onChange={(e) => setExpDescription(e.target.value)}
              placeholder="Briefly describe your responsibilities and technical impact"
              className="w-full bg-[#0A0E13] border border-[#1F2937] text-xs text-white p-2.5 rounded-xl focus:outline-none focus:border-[#A3E635]"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="py-2 px-5 rounded-xl bg-[#182619] border border-[#2E4A28] text-[#A3E635] font-bold text-xs hover:bg-[#233824] transition-colors flex items-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Experience</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

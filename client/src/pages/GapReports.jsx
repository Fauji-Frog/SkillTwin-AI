import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  XCircle,
  MinusCircle,
  Flag,
  FileCheck,
  ShieldAlert,
  Building,
  GraduationCap,
  BookOpen,
  Briefcase,
  Lightbulb,
  ArrowRight,
  Info,
  RefreshCw
} from 'lucide-react';
import api from '../api/client';
import { eligibilityApi } from '../api/eligibilityApi';
import { ELIGIBILITY_GUIDE_NOTE } from '../mocks/eligibilityMock';

const CHECK_LABELS = {
  major: { title: 'Academic Major', Icon: GraduationCap },
  degree: { title: 'Degree Level', Icon: BookOpen },
  experience: { title: 'Work / Project Experience', Icon: Briefcase }
};

export default function GapReports() {
  const [searchParams] = useSearchParams();
  const queryReportId = searchParams.get('id');

  const [reports, setReports] = useState([]);
  const [selectedReport, setSelectedReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [flaggingItemId, setFlaggingItemId] = useState(null);
  const [flagReason, setFlagReason] = useState('');
  const [submittingFlag, setSubmittingFlag] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    loadReports();
  }, [queryReportId]);

  async function loadReports() {
    setLoading(true);
    try {
      const res = await eligibilityApi.getReports();
      if (res.success && res.data.length > 0) {
        setReports(res.data);
        const target = queryReportId
          ? res.data.find((r) => (r.id || r._id) === queryReportId) || res.data[0]
          : res.data[0];
        setSelectedReport(target);
      } else {
        setReports([]);
        setSelectedReport(null);
      }
    } catch (err) {
      console.warn('Failed to load reports');
    } finally {
      setLoading(false);
    }
  }

  // Student Flagging with Persistent Reason (Match score remains unchanged!)
  async function handleFlag(itemId) {
    if (!flagReason || flagReason.trim().length === 0) return;
    setSubmittingFlag(true);
    setStatusMessage('');

    try {
      const reportId = selectedReport.id || selectedReport._id;
      const trimmedReason = flagReason.trim();
      const res = await eligibilityApi.flagReportItem(reportId, itemId, trimmedReason);

      if (res.success && res.data) {
        let updatedReport = res.data;

        // If flagging an eligibility check against a backend that only persists skill items,
        // reflect the student's flag locally so UI feedback remains consistent.
        if (String(itemId).startsWith('eligibility-')) {
          const checkType = String(itemId).replace('eligibility-', '');
          updatedReport = {
            ...updatedReport,
            profileChecks: (updatedReport.profileChecks || selectedReport.profileChecks || []).map((c) =>
              c.type === checkType ? { ...c, isFlagged: true, flagReason: trimmedReason } : c
            )
          };
        }

        setSelectedReport(updatedReport);
        setReports((prev) =>
          prev.map((r) => ((r.id || r._id) === reportId ? updatedReport : r))
        );
        setFlaggingItemId(null);
        setFlagReason('');
        setStatusMessage('Assessment flagged successfully for faculty/mentor review.');
      }
    } catch (e) {
      setStatusMessage('Flagging failed. Please try again.');
    } finally {
      setSubmittingFlag(false);
    }
  }

  async function handleReanalyze() {
    const circularId = selectedReport?.circularId;
    if (!circularId) return;
    setReanalyzing(true);
    setStatusMessage('');
    try {
      const res = await api.post(`/job-circulars/${circularId}/analyze`);
      if (res.success && res.data) {
        const newRep = res.data;
        setReports((prev) => [newRep, ...prev]);
        setSelectedReport(newRep);
        setStatusMessage('Re-analyzed using your latest skills, evidence, and profile data.');
      }
    } catch (err) {
      setStatusMessage(err.message || 'Failed to re-analyze circular.');
    } finally {
      setReanalyzing(false);
    }
  }

  const getStatusBadge = (status) => {
    switch (status) {
      case 'matched':
        return (
          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#182619] text-[#A3E635] border border-[#2E4A28] inline-flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            <span>Matched (Evidence Proven)</span>
          </span>
        );
      case 'partial':
        return (
          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20 inline-flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" />
            <span>Partial Match</span>
          </span>
        );
      case 'missing_evidence':
        return (
          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-orange-500/10 text-orange-400 border border-orange-500/20 inline-flex items-center gap-1">
            <HelpCircle className="w-3 h-3" />
            <span>Missing Evidence</span>
          </span>
        );
      case 'gap':
      default:
        return (
          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20 inline-flex items-center gap-1">
            <XCircle className="w-3 h-3" />
            <span>Skill Gap</span>
          </span>
        );
    }
  };

  const getEligibilityBadge = (status) => {
    switch (status) {
      case 'matched':
        return (
          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#182619] text-[#A3E635] border border-[#2E4A28] inline-flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            <span>Matched</span>
          </span>
        );
      case 'not_matched':
        return (
          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20 inline-flex items-center gap-1">
            <XCircle className="w-3 h-3" />
            <span>Not Matched</span>
          </span>
        );
      case 'unknown':
        return (
          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20 inline-flex items-center gap-1">
            <HelpCircle className="w-3 h-3" />
            <span>Unknown</span>
          </span>
        );
      case 'not_required':
      default:
        return (
          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-slate-800/80 text-slate-300 border border-slate-700 inline-flex items-center gap-1">
            <MinusCircle className="w-3 h-3" />
            <span>Not Required</span>
          </span>
        );
    }
  };

  const profileChecks = Array.isArray(selectedReport?.profileChecks) ? selectedReport.profileChecks : [];
  const hasProfileChecks = profileChecks.length > 0;
  const notMatchedChecks = profileChecks.filter((c) => c.status === 'not_matched');
  const unknownChecks = profileChecks.filter((c) => c.status === 'unknown');
  const allProfileUnknown = hasProfileChecks && unknownChecks.length === profileChecks.length;
  const disclaimerText = selectedReport?.disclaimer?.includes(ELIGIBILITY_GUIDE_NOTE)
    ? selectedReport.disclaimer
    : selectedReport?.disclaimer
    ? `${ELIGIBILITY_GUIDE_NOTE} ${selectedReport.disclaimer}`
    : ELIGIBILITY_GUIDE_NOTE;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Page Title & Report Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-white tracking-tight">Skill-Gap Analysis</h1>
            {eligibilityApi.isMockMode() && (
              <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-300">
                Mock API Mode Active
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Evidence-grounded comparison between job requirements and verified student artifacts.
          </p>
        </div>

        {reports.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 shrink-0">Select Report:</span>
            <select
              value={selectedReport?.id || selectedReport?._id}
              onChange={(e) => {
                const rep = reports.find((r) => (r.id || r._id) === e.target.value);
                if (rep) {
                  setSelectedReport(rep);
                  setFlaggingItemId(null);
                  setFlagReason('');
                }
              }}
              className="w-full sm:w-auto bg-[#121822] border border-[#1E293B] text-xs text-white p-2 rounded-xl focus:outline-none focus:border-[#A3E635]"
            >
              {reports.map((r) => (
                <option key={r.id || r._id} value={r.id || r._id}>
                  {r.jobTitle} - {r.company} ({r.matchScore}% match)
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {statusMessage && (
        <div className="p-3 rounded-xl bg-[#182619] border border-[#2E4A28] text-[#A3E635] text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-[#121822] border border-[#1E293B] rounded-2xl p-12 text-center text-xs text-slate-400">
          Loading reports...
        </div>
      ) : !selectedReport ? (
        <div className="bg-[#121822] border border-[#1E293B] rounded-2xl p-12 text-center">
          <BarChart3 className="w-8 h-8 text-slate-600 mx-auto mb-2" />
          <h3 className="text-sm font-bold text-white">No Reports Generated Yet</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            Submit a job circular under "Job Circulars" and run gap analysis to see your skill and eligibility results.
          </p>
        </div>
      ) : (
        <>
          {/* Header Card with Circular Match Score */}
          <div className="bg-[#121822] border border-[#1E293B] rounded-2xl p-5 sm:p-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
                  <Building className="w-3.5 h-3.5" />
                  <span>{selectedReport.company}</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-black text-white">{selectedReport.jobTitle}</h2>
                <div className="text-xs text-slate-400 mt-1">
                  Analyzed against {selectedReport.totalRequired} verified technical requirements
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2.5">
                  <Link
                    to={`/learning-path?reportId=${selectedReport.id || selectedReport._id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#182619] border border-[#2E4A28] text-[#A3E635] text-xs font-bold hover:bg-[#233824] transition-colors"
                  >
                    <span>View Recommended Learning Path</span>
                    <span>&rarr;</span>
                  </Link>
                  {selectedReport.circularId && !eligibilityApi.isMockMode() && (
                    <button
                      type="button"
                      disabled={reanalyzing}
                      onClick={handleReanalyze}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E1318] border border-[#1E293B] text-slate-200 text-xs font-semibold hover:border-[#A3E635] hover:text-[#A3E635] transition-colors disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${reanalyzing ? 'animate-spin' : ''}`} />
                      <span>{reanalyzing ? 'Re-analyzing...' : 'Re-analyze with latest evidence'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Match Score Gauge */}
              <div className="flex items-center gap-4 bg-[#0E1318] border border-[#1E293B] px-5 py-3 rounded-2xl self-start md:self-auto">
                <div className="text-right">
                  <div className="text-3xl font-black text-[#A3E635]">
                    {selectedReport.matchScore}%
                  </div>
                  <div className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">
                    Match Confidence
                  </div>
                </div>

                {/* Score Breakdown Pills */}
                <div className="h-10 w-[1px] bg-[#1E293B]" />
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                  <div className="text-slate-400">
                    Proven:{' '}
                    <span className="text-[#A3E635] font-bold">
                      {selectedReport.matchedCount || 0}
                    </span>
                  </div>
                  <div className="text-slate-400">
                    Partial:{' '}
                    <span className="text-amber-400 font-bold">
                      {selectedReport.partialCount || 0}
                    </span>
                  </div>
                  <div className="text-slate-400">
                    No Proof:{' '}
                    <span className="text-orange-400 font-bold">
                      {selectedReport.missingCount || 0}
                    </span>
                  </div>
                  <div className="text-slate-400">
                    Gaps:{' '}
                    <span className="text-rose-400 font-bold">
                      {selectedReport.gapCount || 0}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Official SRS Disclaimer Banner */}
          <div className="bg-[#141A14] border border-[#233827] rounded-xl p-3.5 flex items-start gap-3">
            <ShieldAlert className="w-4 h-4 text-[#A3E635] shrink-0 mt-0.5" />
            <p className="text-xs text-slate-300 leading-relaxed">
              <span className="font-bold text-[#A3E635]">Guidance Notice:</span> {disclaimerText}
            </p>
          </div>

          {/* Compare with previous report */}
          {selectedReport.previousReportComparison && (
            <div className="bg-[#121822] border border-[#1E293B] rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <BarChart3 className="w-4 h-4 text-[#A3E635]" />
                  <span>Compare with previous report</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className="text-slate-400">
                    Then: <strong className="text-white">{selectedReport.previousReportComparison.previousScore}%</strong>
                  </span>
                  <span className="text-slate-500">&rarr;</span>
                  <span className="text-slate-400">
                    Now: <strong className="text-[#A3E635]">{selectedReport.previousReportComparison.currentScore}%</strong>
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                      selectedReport.previousReportComparison.scoreDelta > 0
                        ? 'bg-[#182619] text-[#A3E635]'
                        : selectedReport.previousReportComparison.scoreDelta < 0
                        ? 'bg-rose-500/10 text-rose-300'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {selectedReport.previousReportComparison.scoreDelta > 0
                      ? `+${selectedReport.previousReportComparison.scoreDelta}%`
                      : `${selectedReport.previousReportComparison.scoreDelta}%`}
                  </span>
                </div>
              </div>
              {selectedReport.previousReportComparison.changedSkills?.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {selectedReport.previousReportComparison.changedSkills.map((ch, idx) => (
                    <span
                      key={idx}
                      className="text-[11px] px-2.5 py-1 rounded-lg bg-[#0E1318] border border-[#1E293B] text-slate-200"
                    >
                      <strong className="text-white">{ch.skillName}:</strong> {ch.fromStatus} &rarr;{' '}
                      <span className="text-[#A3E635] font-semibold">{ch.toStatus}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">
                  No individual skill statuses changed since the previous analysis of this circular.
                </p>
              )}
            </div>
          )}

          {/* Eligibility Checks Card (Rendered ABOVE skill results; omitted for legacy reports without profileChecks) */}
          {hasProfileChecks && (
            <div className="bg-[#121822] border border-[#1E293B] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <GraduationCap className="w-4 h-4 text-[#A3E635]" />
                    <span>Eligibility Checks (Major, Degree &amp; Experience)</span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Profile eligibility comparison is shown separately and does not alter your skill match score.
                  </p>
                </div>
                <span className="text-[10px] font-mono text-slate-400">
                  {ELIGIBILITY_GUIDE_NOTE}
                </span>
              </div>

              {/* Empty Profile Friendly Prompt */}
              {allProfileUnknown && (
                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <div className="text-xs text-amber-100 leading-relaxed">
                      <span className="font-bold">No profile eligibility details added yet.</span> Add your academic major, degree level, and experience in Student Profile to see how you match this role.
                    </div>
                  </div>
                  <Link
                    to="/profile"
                    className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 text-black font-bold text-xs hover:bg-amber-300 transition-colors self-start sm:self-auto"
                  >
                    <span>Complete Your Profile</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}

              {/* Calm summary banner when one or more checks are not matched */}
              {notMatchedChecks.length > 0 && (
                <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-rose-200 leading-relaxed">
                    <span className="font-bold">
                      {notMatchedChecks.length} of {profileChecks.length} profile requirement
                      {profileChecks.length === 1 ? '' : 's'}{' '}
                      {notMatchedChecks.length === 1 ? 'is' : 'are'} not met.
                    </span>{' '}
                    Review the suggestions below to see what you can update or target next.
                  </p>
                </div>
              )}

              <div className="space-y-3">
                {profileChecks.map((check) => {
                  const meta = CHECK_LABELS[check.type] || { title: check.type, Icon: Info };
                  const CheckIcon = meta.Icon;
                  const checkItemId = `eligibility-${check.type}`;

                  return (
                    <div
                      key={check.type}
                      className="bg-[#0E1318] border border-[#1E293B] rounded-xl p-4 space-y-2.5 hover:border-[#2D3F54] transition-all"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <CheckIcon className="w-4 h-4 text-[#A3E635] shrink-0" />
                          <span className="text-sm font-bold text-white">{meta.title}</span>
                          {check.isFlagged && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-300 border border-rose-500/30 inline-flex items-center gap-1">
                              <Flag className="w-3 h-3 text-rose-400" />
                              <span>Flagged by Student</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {getEligibilityBadge(check.status)}
                          <button
                            type="button"
                            onClick={() => {
                              if (flaggingItemId === checkItemId) {
                                setFlaggingItemId(null);
                              } else {
                                setFlaggingItemId(checkItemId);
                                setFlagReason(check.flagReason || '');
                              }
                            }}
                            className={`text-[11px] px-2 py-1 rounded-lg border transition-colors inline-flex items-center gap-1 ${
                              check.isFlagged
                                ? 'bg-rose-500/10 border-rose-500/20 text-rose-300'
                                : 'bg-[#141B24] border-[#202B38] text-slate-400 hover:text-[#A3E635]'
                            }`}
                            title="Flag a wrong eligibility check"
                          >
                            <Flag className="w-3 h-3" />
                            <span>{check.isFlagged ? 'Review Flag' : 'Flag'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-[#121822] border border-[#1E293B] rounded-lg p-3">
                        <div>
                          <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                            Required
                          </span>
                          <span className="font-semibold text-white">
                            {check.required || 'Not specified'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                            Your Value
                          </span>
                          <span className="font-semibold text-slate-200">
                            {check.studentValue || 'Not provided'}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">{check.message}</p>

                      {check.status === 'unknown' && (
                        <div className="pt-1">
                          <Link
                            to="/profile"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-200 underline"
                          >
                            <span>Add this to your profile</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                      )}

                      {check.status === 'not_matched' && check.suggestion && (
                        <div className="p-3 rounded-lg bg-rose-950/20 border border-rose-500/30 flex items-start gap-2.5">
                          <Lightbulb className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                          <div className="text-xs text-slate-200 leading-relaxed">
                            <span className="font-bold text-amber-300">Suggestion: </span>
                            <span>{check.suggestion}</span>
                          </div>
                        </div>
                      )}

                      {check.isFlagged && check.flagReason && (
                        <div className="text-[11px] text-rose-300/90 bg-rose-950/20 border border-rose-900/30 p-2.5 rounded-lg flex items-start gap-2">
                          <Flag className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-bold text-rose-300">Student Flag Note: </span>
                            <span>"{check.flagReason}"</span>
                          </div>
                        </div>
                      )}

                      {flaggingItemId === checkItemId && (
                        <div className="mt-2 p-3.5 bg-[#161414] border border-[#3D2525] rounded-xl space-y-2.5">
                          <div className="text-xs font-semibold text-rose-300 flex items-center gap-1.5">
                            <Flag className="w-3.5 h-3.5" />
                            <span>Flag this eligibility check for review</span>
                          </div>
                          <p className="text-[11px] text-slate-400">
                            Explain why this eligibility check or extracted circular requirement looks inaccurate:
                          </p>
                          <input
                            type="text"
                            value={flagReason}
                            onChange={(e) => setFlagReason(e.target.value)}
                            placeholder="e.g. The circular accepts CSE equivalents, or my internship duration is 14 months."
                            className="w-full bg-[#0A0E13] border border-[#2D1B1B] text-xs text-white p-2.5 rounded-lg focus:outline-none focus:border-rose-400"
                          />
                          <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                            <span className="text-[10px] text-slate-500 italic">
                              * {ELIGIBILITY_GUIDE_NOTE}
                            </span>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => setFlaggingItemId(null)}
                                className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleFlag(checkItemId)}
                                disabled={submittingFlag || !flagReason.trim()}
                                className="px-4 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold disabled:opacity-50"
                              >
                                {submittingFlag ? 'Saving...' : 'Submit Flag'}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Gap Items Table / Cards */}
          <div className="bg-[#121822] border border-[#1E293B] rounded-2xl p-5 sm:p-6">
            <h3 className="text-sm font-bold text-white mb-4">
              Requirement-by-Requirement Evidence Audit ({selectedReport.items?.length || 0})
            </h3>

            <div className="space-y-4">
              {selectedReport.items?.map((item) => {
                const itemId = item.id || item._id;

                return (
                  <div
                    key={itemId}
                    className="bg-[#0E1318] border border-[#1E293B] rounded-xl p-4 hover:border-[#2D3F54] transition-all"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 flex-wrap">
                        <div className="text-sm font-bold text-white">{item.skillName}</div>
                        <span className="text-[10px] text-slate-500 bg-[#161F2A] px-2 py-0.5 rounded-md">
                          {item.category || 'Technical'}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Recorded Level: <span className="font-semibold text-white">{item.studentLevel}</span>
                        </span>

                        {item.isFlagged && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-300 border border-rose-500/30 inline-flex items-center gap-1">
                            <Flag className="w-3 h-3 text-rose-400" />
                            <span>Flagged by Student</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        {getStatusBadge(item.status)}
                        <button
                          onClick={() => {
                            if (flaggingItemId === itemId) {
                              setFlaggingItemId(null);
                            } else {
                              setFlaggingItemId(itemId);
                              setFlagReason(item.flagReason || '');
                            }
                          }}
                          className={`text-[11px] px-2 py-1 rounded-lg border transition-colors inline-flex items-center gap-1 ${
                            item.isFlagged
                              ? 'bg-rose-500/10 border-rose-500/20 text-rose-300'
                              : 'bg-[#141B24] border-[#202B38] text-slate-400 hover:text-[#A3E635]'
                          }`}
                          title="Flag evaluation for review"
                        >
                          <Flag className="w-3 h-3" />
                          <span>{item.isFlagged ? 'Review Flag' : 'Flag'}</span>
                        </button>
                      </div>
                    </div>

                    {/* AI Assessment Rationale & Plain-English Summary */}
                    <div className="text-xs text-slate-300 mt-2.5 leading-relaxed">
                      {item.reason}
                    </div>
                    {item.explanation && (
                      <div className="mt-2 text-xs text-slate-200 bg-[#121822] border border-[#1E293B] px-3 py-2 rounded-lg leading-relaxed">
                        {item.explanation}
                      </div>
                    )}

                    {/* Flag Reason Display if previously flagged */}
                    {item.isFlagged && item.flagReason && (
                      <div className="mt-2 text-[11px] text-rose-300/90 bg-rose-950/20 border border-rose-900/30 p-2.5 rounded-lg flex items-start gap-2">
                        <Flag className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold text-rose-300">Student Flag Note: </span>
                          <span>"{item.flagReason}"</span>
                        </div>
                      </div>
                    )}

                    {/* Supporting Evidence Citations (Evidence Grounding for matched & partial only) */}
                    {(item.status === 'matched' || item.status === 'partial') &&
                      ((item.supportingEvidence && item.supportingEvidence.length > 0) || item.evidenceSnippet) && (
                        <div className="mt-3 pt-3 border-t border-[#1E293B] space-y-2">
                          <div className="text-[10px] uppercase font-bold text-[#A3E635] tracking-wider flex items-center gap-1">
                            <FileCheck className="w-3 h-3" />
                            <span>
                              Grounding Evidence Artifacts ({item.supportingEvidence?.length || 1})
                            </span>
                          </div>
                          {(item.supportingEvidence && item.supportingEvidence.length > 0
                            ? item.supportingEvidence
                            : [
                                {
                                  evidenceId: item.bestEvidenceId,
                                  title: item.bestEvidenceTitle || 'Uploaded Evidence',
                                  snippet: item.evidenceSnippet,
                                  similarity: item.similarity
                                }
                              ]
                          ).map((ev, idx) => (
                            <div
                              key={idx}
                              className="bg-[#121820] border border-[#1B2430] p-2.5 rounded-lg text-xs"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="font-bold text-slate-200">
                                  Found in: {ev.title}
                                </div>
                                {typeof ev.similarity === 'number' && (
                                  <span className="text-[10px] font-mono text-[#A3E635]/90 bg-[#182619] border border-[#2E4A28] px-1.5 py-0.5 rounded">
                                    Similarity: {Math.round(ev.similarity * 100)}%
                                  </span>
                                )}
                              </div>
                              {ev.snippet && (
                                <div className="text-[11px] text-slate-400 font-mono mt-1 leading-relaxed">
                                  "{ev.snippet}"
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                    {/* Inline Flag Form */}
                    {flaggingItemId === itemId && (
                      <div className="mt-3 p-3.5 bg-[#161414] border border-[#3D2525] rounded-xl space-y-2.5">
                        <div className="text-xs font-semibold text-rose-300 flex items-center gap-1.5">
                          <Flag className="w-3.5 h-3.5" />
                          <span>Flag this evaluation for human review</span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          Explain why you believe this assessment does not accurately reflect your verified competencies:
                        </p>
                        <input
                          type="text"
                          value={flagReason}
                          onChange={(e) => setFlagReason(e.target.value)}
                          placeholder="e.g. My evidence file in Lab #3 explicitly demonstrates Docker container orchestration in lines 45-80."
                          className="w-full bg-[#0A0E13] border border-[#2D1B1B] text-xs text-white p-2.5 rounded-lg focus:outline-none focus:border-rose-400"
                        />
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-[10px] text-slate-500 italic">
                            * Note: Flagging records your justification without modifying the algorithmic match score.
                          </span>
                          <div className="flex gap-2">
                            <button
                              onClick={() => setFlaggingItemId(null)}
                              className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => handleFlag(itemId)}
                              disabled={submittingFlag || !flagReason.trim()}
                              className="px-4 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold disabled:opacity-50"
                            >
                              {submittingFlag ? 'Saving...' : 'Submit Flag'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

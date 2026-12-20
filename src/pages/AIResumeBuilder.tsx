import { useMemo, useState } from 'react';
import { WorkspaceShell } from '../components/WorkspaceShell';
import { useApp } from '../context/AppContext';
import { authedFetch } from '../lib/api';
import { checkAuthenticity } from '../lib/authenticity';
import type { ResumeExperienceEntry, ResumeProjectEntry } from '../types';

interface TailorResult {
  rationale: string;
  keptSkills: string[];
  setAsideSkills: string[];
  missingSkills: string[];
  tailoredSummary: string;
  tailoredExperiences: ResumeExperienceEntry[];
}

const DEFAULT_SUGGESTED_BULLET =
  'Used Microsoft Excel to organize project data, perform pivot calculations, and present findings to a 12-person seminar.';

export function AIResumeBuilder() {
  const {
    state,
    updateResumeDraft,
    saveActiveResumeDraft,
    saveResumeSnapshot,
    restoreResumeVersion,
    deleteResumeVersion,
  } = useApp();

  const { resumeDraft } = state;
  const [suggestedBullet, setSuggestedBullet] = useState(
    state.acceptedSuggestion ? resumeDraft.primaryBullet : DEFAULT_SUGGESTED_BULLET
  );
  const [rewriting, setRewriting] = useState(false);
  const [rewriteError, setRewriteError] = useState<string | null>(null);
  const [pdfNotice, setPdfNotice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [snapshotLabel, setSnapshotLabel] = useState('');

  // Job-focused resume tailoring states
  const [tailorJd, setTailorJd] = useState(state.jobDescription);
  const [showJdInput, setShowJdInput] = useState(false);
  const [tailoring, setTailoring] = useState(false);
  const [tailorError, setTailorError] = useState<string | null>(null);
  const [tailorResult, setTailorResult] = useState<TailorResult | null>(null);
  const [keptSkills, setKeptSkills] = useState<string[]>([]);
  const [setAsideSkills, setSetAsideSkills] = useState<string[]>([]);
  const [tailoredSummaryDraft, setTailoredSummaryDraft] = useState('');
  const [applyBullets, setApplyBullets] = useState(true);

  // Quick-add forms
  const [newExpTitle, setNewExpTitle] = useState('');
  const [newExpBullet, setNewExpBullet] = useState('');
  const [newProjTitle, setNewProjTitle] = useState('');
  const [newProjDesc, setNewProjDesc] = useState('');
  const [newProjTech, setNewProjTech] = useState('');
  const [newEduText, setNewEduText] = useState('');
  const [newAchievement, setNewAchievement] = useState('');

  const handleDownloadPdf = () => {
    setPdfNotice(true);
    window.print();
  };

  const handleSaveResume = async () => {
    setSaving(true);
    setSaveToast(null);
    try {
      await saveActiveResumeDraft();
      setSaveToast('Resume saved to your account.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSnapshot = async () => {
    const label = snapshotLabel.trim() || `${state.targetRole} Draft (${new Date().toLocaleDateString()})`;
    setSaving(true);
    try {
      await saveResumeSnapshot(label);
      setSnapshotLabel('');
      setSaveToast(`Saved version snapshot: "${label}"`);
    } finally {
      setSaving(false);
    }
  };

  const verifiedContextText = useMemo(() => {
    const skillNames = state.verifiedSkills.map((s) => s.skillName).join(', ');
    const techNames = state.projects
      .filter((p) => p.status === 'Verified')
      .flatMap((p) => p.verification?.technologiesUsed ?? p.requiredTools)
      .join(', ');
    return `${state.resumeText}\n${skillNames}\n${techNames}`;
  }, [state.resumeText, state.verifiedSkills, state.projects]);

  const bulletCheck = useMemo(
    () =>
      checkAuthenticity(
        resumeDraft.primaryBullet || '',
        suggestedBullet,
        verifiedContextText
      ),
    [resumeDraft.primaryBullet, suggestedBullet, verifiedContextText]
  );

  const tailoredSummaryCheck = useMemo(
    () =>
      checkAuthenticity(
        resumeDraft.summary || '',
        tailoredSummaryDraft,
        `${verifiedContextText}\n${resumeDraft.skillsLine}\n${resumeDraft.experiences
          .map((e) => `${e.title} ${e.bullets.join(' ')}`)
          .join('\n')}`
      ),
    [resumeDraft.summary, resumeDraft.skillsLine, resumeDraft.experiences, tailoredSummaryDraft, verifiedContextText]
  );

  const handleTailorToJob = async () => {
    const jdToUse = (tailorJd || state.jobDescription).trim();
    if (!jdToUse) {
      setShowJdInput(true);
      setTailorError('Paste the company job description below first so we can match your relevant skills.');
      return;
    }
    setTailoring(true);
    setTailorError(null);
    setTailorResult(null);
    try {
      const data = await authedFetch<TailorResult>('/api/tailor-resume', {
        targetRole: state.targetRole,
        jobDescription: jdToUse,
        skillsLine: resumeDraft.skillsLine,
        summary: resumeDraft.summary,
        experiences: resumeDraft.experiences,
        resumeText: state.resumeText,
        verifiedSkills: state.verifiedSkills.map((s) => s.skillName),
      });
      setTailorResult(data);
      setKeptSkills(data.keptSkills);
      setSetAsideSkills(data.setAsideSkills);
      setTailoredSummaryDraft(data.tailoredSummary);
      setApplyBullets(data.tailoredExperiences.length > 0);
    } catch (err) {
      setTailorError(err instanceof Error ? err.message : 'Unable to tailor resume right now.');
    } finally {
      setTailoring(false);
    }
  };

  const moveSkillToSetAside = (skill: string) => {
    setKeptSkills((prev) => prev.filter((s) => s !== skill));
    setSetAsideSkills((prev) => (prev.includes(skill) ? prev : [...prev, skill]));
  };

  const moveSkillToKept = (skill: string) => {
    setSetAsideSkills((prev) => prev.filter((s) => s !== skill));
    setKeptSkills((prev) => (prev.includes(skill) ? prev : [...prev, skill]));
  };

  const handleApplyTailoredResume = async () => {
    if (!tailorResult) return;
    setSaving(true);
    try {
      // Auto-backup current resume so extra skills are never lost
      const backupLabel = `Full Backup before ${state.targetRole} Tailor (${new Date().toLocaleDateString()})`;
      await saveResumeSnapshot(backupLabel);

      const nextExps =
        applyBullets && tailorResult.tailoredExperiences.length > 0
          ? resumeDraft.experiences.map((exp) => {
              const matched = tailorResult.tailoredExperiences.find((t) => t.id === exp.id);
              return matched && matched.bullets.length > 0
                ? { ...exp, bullets: matched.bullets }
                : exp;
            })
          : resumeDraft.experiences;

      const nextSkillsLine = keptSkills.length > 0 ? keptSkills.join(', ') : resumeDraft.skillsLine;
      const nextPrimaryBullet = nextExps[0]?.bullets[0] ?? resumeDraft.primaryBullet;

      updateResumeDraft({
        skillsLine: nextSkillsLine,
        summary: tailoredSummaryDraft.trim() || resumeDraft.summary,
        experiences: nextExps,
        primaryBullet: nextPrimaryBullet,
      });

      setTailorResult(null);
      setSaveToast(
        `Resume tailored to match the job (${keptSkills.length} relevant skills kept, ${setAsideSkills.length} extra skills tucked aside). Your full backup was saved in "Saved Resume Versions".`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRefreshRewrite = async () => {
    setRewriting(true);
    setRewriteError(null);
    try {
      const data = await authedFetch<{ improved: string; warnings?: string[] }>('/api/rewrite', {
        bullet: resumeDraft.primaryBullet || 'Worked with Excel for college project.',
        targetRole: state.targetRole,
        context: verifiedContextText,
        strictGuardrails: state.preferences.authenticGuardrails,
      });
      setSuggestedBullet(data.improved);
    } catch (err) {
      setRewriteError(err instanceof Error ? err.message : 'Unable to refresh suggestion.');
    } finally {
      setRewriting(false);
    }
  };

  const verifiedProjects = resumeDraft.projects.filter((p) => p.verified);
  const unverifiedProjects = resumeDraft.projects.filter((p) => !p.verified);

  const handleAddExperience = () => {
    if (!newExpTitle.trim() || !newExpBullet.trim()) return;
    updateResumeDraft({
      experiences: [
        ...resumeDraft.experiences,
        {
          id: `exp-${Date.now()}`,
          title: newExpTitle.trim(),
          bullets: [newExpBullet.trim()],
        },
      ],
    });
    setNewExpTitle('');
    setNewExpBullet('');
  };

  const handleRemoveExperience = (id: string) => {
    updateResumeDraft({
      experiences: resumeDraft.experiences.filter((e) => e.id !== id),
    });
  };

  const handleAddUnverifiedProject = () => {
    if (!newProjTitle.trim() || !newProjDesc.trim()) return;
    const entry: ResumeProjectEntry = {
      id: `proj-${Date.now()}`,
      title: newProjTitle.trim(),
      description: newProjDesc.trim(),
      technologies: newProjTech
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      verified: false,
    };
    updateResumeDraft({
      projects: [...resumeDraft.projects, entry],
    });
    setNewProjTitle('');
    setNewProjDesc('');
    setNewProjTech('');
  };

  const handleRemoveProject = (id: string) => {
    updateResumeDraft({
      projects: resumeDraft.projects.filter((p) => p.id !== id),
    });
  };

  const handleAddEducation = () => {
    if (!newEduText.trim()) return;
    updateResumeDraft({
      education: [...resumeDraft.education, { id: `edu-${Date.now()}`, text: newEduText.trim() }],
    });
    setNewEduText('');
  };

  const handleRemoveEducation = (id: string) => {
    updateResumeDraft({
      education: resumeDraft.education.filter((e) => e.id !== id),
    });
  };

  const handleAddAchievement = () => {
    if (!newAchievement.trim()) return;
    updateResumeDraft({
      achievements: [...resumeDraft.achievements, newAchievement.trim()],
    });
    setNewAchievement('');
  };

  const handleRemoveAchievement = (idx: number) => {
    updateResumeDraft({
      achievements: resumeDraft.achievements.filter((_, i) => i !== idx),
    });
  };

  const projectsPreviewSection = (
    <div className="flex flex-col gap-sm">
      <h3 className="font-headline text-label-md text-primary tracking-wide uppercase">
        Projects
      </h3>
      {verifiedProjects.length > 0 && (
        <div className="flex flex-col gap-xs">
          <span className="text-label-sm text-on-success-soft font-semibold">
            Verified Projects
          </span>
          {verifiedProjects.map((proj) => (
            <div key={proj.id} className="pl-sm border-l-2 border-success">
              <div className="flex items-center gap-xs flex-wrap">
                <p className="text-label-lg text-on-surface">{proj.title}</p>
                <span className="px-xs py-0.5 rounded bg-success-soft text-on-success-soft text-label-sm">
                  Verified
                </span>
              </div>
              <p className="text-body-sm text-on-surface-secondary">{proj.description}</p>
              {proj.technologies.length > 0 && (
                <p className="text-body-sm text-on-surface-secondary mt-0.5">
                  <strong>Tools:</strong> {proj.technologies.join(', ')}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
      {unverifiedProjects.length > 0 && (
        <div className="flex flex-col gap-xs">
          {verifiedProjects.length > 0 && (
            <span className="text-label-sm text-on-surface-secondary font-semibold">
              Other Projects (Self-Reported)
            </span>
          )}
          {unverifiedProjects.map((proj) => (
            <div key={proj.id}>
              <p className="text-label-lg text-on-surface">{proj.title}</p>
              <p className="text-body-sm text-on-surface-secondary">{proj.description}</p>
              {proj.technologies.length > 0 && (
                <p className="text-body-sm text-on-surface-secondary">
                  <strong>Tools:</strong> {proj.technologies.join(', ')}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const educationPreviewSection = (
    <div className="flex flex-col gap-xs">
      <h3 className="font-headline text-label-md text-primary tracking-wide uppercase">
        Education &amp; Achievements
      </h3>
      {resumeDraft.education.map((edu) => (
        <p key={edu.id} className="text-body-sm text-on-surface">
          {edu.text}
        </p>
      ))}
      {resumeDraft.achievements.length > 0 && (
        <ul className="list-disc pl-lg text-body-sm text-on-surface-secondary mt-xs">
          {resumeDraft.achievements.map((ach, i) => (
            <li key={`${ach}-${i}`}>{ach}</li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <WorkspaceShell activeNav="resume-builder">
      <main className="max-w-7xl w-full mx-auto px-lg lg:px-2xl py-2xl flex flex-col gap-xl">
        <div className="flex flex-wrap items-center justify-between gap-md no-print">
          <div>
            <h1 className="font-headline text-display-lg-mobile lg:text-display-lg text-on-surface">
              AI Resume Builder
            </h1>
            <p className="font-body text-body-md text-on-surface-secondary">
              Refine your real experience for {state.targetRole} roles without fabricating
              qualifications.
            </p>
          </div>
          <div className="flex items-center gap-sm flex-wrap">
            {state.preferences.authenticGuardrails && (
              <span className="px-md py-xs rounded-full bg-warning-soft text-on-warning-soft text-label-sm whitespace-nowrap">
                Authentic Mode Active
              </span>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveResume()}
              className="px-lg py-sm rounded-md border border-outline bg-surface-card hover:bg-surface-subtle text-label-md text-on-surface cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Resume'}
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-sm px-xl py-sm rounded-md bg-primary text-on-primary hover:bg-primary-hover text-label-lg cursor-pointer whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-headline-sm" aria-hidden="true">
                picture_as_pdf
              </span>
              <span>Download PDF</span>
            </button>
          </div>
        </div>

        {saveToast && (
          <div className="p-md rounded-lg bg-success-soft border border-outline text-on-success-soft text-body-sm flex items-center justify-between gap-md no-print">
            <span>{saveToast}</span>
            <button
              type="button"
              onClick={() => setSaveToast(null)}
              className="font-semibold underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {pdfNotice && (
          <div className="p-md rounded-lg bg-primary-soft border border-outline text-on-primary-soft text-body-sm flex items-center justify-between gap-md no-print">
            <span>
              Print dialog opened! Choose &ldquo;Save as PDF&rdquo; to export your clean{' '}
              {state.targetRole} resume.
            </span>
            <button
              type="button"
              onClick={() => setPdfNotice(false)}
              className="font-semibold underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-xl items-start">
          {/* Left: Section Editor & AI Suggestions */}
          <section className="lg:col-span-6 flex flex-col gap-lg no-print">
            {/* Tailor Resume to Specific Job Requirements */}
            <article className="bg-surface-card border border-primary/40 rounded-lg p-xl shadow-sm flex flex-col gap-md">
              <div className="flex flex-wrap items-center justify-between gap-sm">
                <div>
                  <h2 className="font-headline text-headline-sm text-on-surface flex items-center gap-xs">
                    <span className="material-symbols-outlined text-primary text-[20px]" aria-hidden="true">
                      filter_alt
                    </span>
                    Tailor Resume to Job Requirements
                  </h2>
                  <p className="text-body-sm text-on-surface-secondary mt-0.5">
                    Have extra skills the company didn&apos;t ask for? Keep only job-relevant skills
                    front and center—your full resume is backed up automatically first.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-sm">
                <button
                  type="button"
                  disabled={tailoring}
                  onClick={() => void handleTailorToJob()}
                  className="inline-flex items-center gap-xs px-lg py-sm rounded-md bg-primary text-on-primary hover:bg-primary-hover text-label-md cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-headline-sm" aria-hidden="true">
                    auto_awesome
                  </span>
                  <span>{tailoring ? 'Matching Skills...' : 'Tailor Resume to Job'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!showJdInput && !tailorJd) setTailorJd(state.jobDescription);
                    setShowJdInput((v) => !v);
                  }}
                  className="px-md py-sm rounded-md border border-outline bg-surface text-label-md text-on-surface hover:bg-surface-subtle cursor-pointer whitespace-nowrap"
                >
                  {showJdInput ? 'Hide Job Description' : 'Edit / Paste Company JD'}
                </button>
              </div>

              {showJdInput && (
                <label className="flex flex-col gap-xs">
                  <span className="text-label-sm text-on-surface-secondary">
                    Company Job Description (used only for tailoring this draft)
                  </span>
                  <textarea
                    rows={4}
                    value={tailorJd}
                    onChange={(e) => setTailorJd(e.target.value)}
                    placeholder="Paste the exact skills and job requirements the company is hiring for..."
                    className="w-full rounded-md border border-outline bg-surface text-on-surface text-body-sm p-sm focus:border-primary focus:outline-none"
                  />
                </label>
              )}

              {tailorError && (
                <div className="p-sm rounded-md bg-error-soft text-on-error-soft text-body-sm">
                  {tailorError}
                </div>
              )}

              {tailorResult && (
                <div className="p-md rounded-md bg-surface border border-outline flex flex-col gap-md">
                  {tailorResult.rationale && (
                    <p className="text-body-sm text-on-surface-secondary">{tailorResult.rationale}</p>
                  )}

                  {/* Included / Kept Skills */}
                  <div className="flex flex-col gap-xs">
                    <span className="text-label-sm text-on-success-soft font-semibold">
                      Included for This Job ({keptSkills.length}) — click any chip to set aside
                    </span>
                    <div className="flex flex-wrap gap-xs">
                      {keptSkills.length === 0 ? (
                        <span className="text-body-sm text-on-surface-secondary">
                          No matching skills selected. Click a skill below to add it back.
                        </span>
                      ) : (
                        keptSkills.map((skill) => (
                          <button
                            key={skill}
                            type="button"
                            onClick={() => moveSkillToSetAside(skill)}
                            className="inline-flex items-center gap-1 px-sm py-xs rounded-full bg-success-soft text-on-success-soft text-label-sm cursor-pointer hover:opacity-85"
                            title="Click to move to Extra Skills (Set Aside)"
                          >
                            <span>{skill}</span>
                            <span aria-hidden="true">×</span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Extra Skills Set Aside */}
                  <div className="flex flex-col gap-xs">
                    <span className="text-label-sm text-on-surface-secondary font-semibold">
                      Your Extra Skills — Set Aside ({setAsideSkills.length}) — click to include back
                    </span>
                    <div className="flex flex-wrap gap-xs">
                      {setAsideSkills.length === 0 ? (
                        <span className="text-body-sm text-on-surface-secondary">
                          All of your listed skills align with this job description.
                        </span>
                      ) : (
                        setAsideSkills.map((skill) => (
                          <button
                            key={skill}
                            type="button"
                            onClick={() => moveSkillToKept(skill)}
                            className="inline-flex items-center gap-1 px-sm py-xs rounded-full bg-surface-subtle text-on-surface-secondary border border-outline text-label-sm cursor-pointer hover:border-primary hover:text-on-surface"
                            title="Click to include in this tailored resume"
                          >
                            <span aria-hidden="true">+</span>
                            <span>{skill}</span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Missing Job Requirements (Never Added) */}
                  {tailorResult.missingSkills.length > 0 && (
                    <div className="flex flex-col gap-xs">
                      <span className="text-label-sm text-on-warning-soft font-semibold">
                        Required by Job but Not on Your Resume ({tailorResult.missingSkills.length}) — never added
                      </span>
                      <div className="flex flex-wrap gap-xs">
                        {tailorResult.missingSkills.map((skill) => (
                          <span
                            key={skill}
                            className="px-sm py-xs rounded-full bg-warning-soft text-on-warning-soft text-label-sm"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Tailored Summary Preview */}
                  <label className="flex flex-col gap-xs pt-xs border-t border-outline">
                    <span className="text-label-sm text-on-surface-secondary">
                      Tailored Summary Preview (editable)
                    </span>
                    <textarea
                      rows={3}
                      value={tailoredSummaryDraft}
                      onChange={(e) => setTailoredSummaryDraft(e.target.value)}
                      className="w-full rounded-md border border-outline bg-surface-card text-on-surface text-body-sm p-sm focus:border-primary focus:outline-none"
                    />
                  </label>

                  {state.preferences.authenticGuardrails && tailoredSummaryDraft.trim() && (
                    tailoredSummaryCheck.isClean ? (
                      <span className="text-label-sm text-on-success-soft inline-flex items-center gap-xs">
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          verified_user
                        </span>
                        Fact-check passed: tailored summary uses only your existing info.
                      </span>
                    ) : (
                      <div className="p-xs rounded bg-warning-soft text-on-warning-soft text-label-sm flex flex-col gap-0.5">
                        {tailoredSummaryCheck.warnings.map((w) => (
                          <span key={w}>⚠ {w}</span>
                        ))}
                      </div>
                    )
                  )}

                  {tailorResult.tailoredExperiences.length > 0 && (
                    <label className="inline-flex items-center gap-xs text-body-sm text-on-surface cursor-pointer">
                      <input
                        type="checkbox"
                        checked={applyBullets}
                        onChange={(e) => setApplyBullets(e.target.checked)}
                        className="rounded text-primary focus:ring-primary"
                      />
                      <span>Also tighten experience bullets to emphasize job-relevant duties</span>
                    </label>
                  )}

                  <div className="flex flex-wrap items-center gap-sm pt-xs">
                    <button
                      type="button"
                      disabled={saving || keptSkills.length === 0}
                      onClick={() => void handleApplyTailoredResume()}
                      className="px-lg py-sm rounded-md bg-primary text-on-primary hover:bg-primary-hover text-label-md cursor-pointer disabled:opacity-60"
                    >
                      {saving ? 'Backing up & Applying...' : 'Backup & Apply to Resume'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTailorResult(null)}
                      className="px-md py-sm rounded-md border border-outline text-label-md text-on-surface hover:bg-surface-subtle cursor-pointer"
                    >
                      Discard
                    </button>
                  </div>
                </div>
              )}
            </article>

            {/* Professional Summary & Skills */}
            <article className="bg-surface-card border border-outline rounded-lg p-xl shadow-sm flex flex-col gap-md">
              <div className="flex items-center justify-between gap-sm">
                <h2 className="font-headline text-headline-sm text-on-surface">
                  Summary &amp; Skills
                </h2>
                <span className="text-label-sm text-primary">Job-Specific Optimization</span>
              </div>
              <textarea
                rows={3}
                value={resumeDraft.summary}
                onChange={(e) => updateResumeDraft({ summary: e.target.value })}
                className="w-full rounded-md border border-outline bg-surface text-on-surface text-body-sm p-md focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary-soft"
              />
              <label className="flex flex-col gap-xs">
                <span className="text-label-sm text-on-surface-secondary">Skills Line</span>
                <input
                  type="text"
                  value={resumeDraft.skillsLine}
                  onChange={(e) => updateResumeDraft({ skillsLine: e.target.value })}
                  className="w-full rounded-md border border-outline bg-surface text-on-surface text-body-sm px-md py-sm focus:border-primary focus:outline-none"
                />
              </label>
            </article>

            {/* AI Rewrite Suggestion Card */}
            <article className="bg-surface-card border border-outline rounded-lg p-xl shadow-sm flex flex-col gap-md">
              <div className="flex items-center justify-between gap-sm flex-wrap">
                <h2 className="font-headline text-headline-sm text-on-surface">
                  AI Bullet Improvement
                </h2>
                <span className="px-sm py-xs rounded-full bg-warning-soft text-on-warning-soft text-label-sm">
                  No Invented Experience
                </span>
              </div>
              <p className="text-body-sm text-on-surface-secondary">
                <strong>Current Bullet:</strong> &ldquo;{resumeDraft.primaryBullet}&rdquo;
              </p>
              <p className="text-body-sm text-on-primary-soft bg-primary-soft p-md rounded-md">
                <strong>Suggested:</strong> &ldquo;{suggestedBullet}&rdquo;
              </p>
              {state.preferences.authenticGuardrails && suggestedBullet.trim() && (
                bulletCheck.isClean ? (
                  <div className="p-sm rounded-md bg-success-soft text-on-success-soft text-body-sm inline-flex items-center gap-xs w-fit">
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      verified_user
                    </span>
                    <span>Fact-check passed: no unverified numbers or tools detected.</span>
                  </div>
                ) : (
                  <div className="p-sm rounded-md bg-warning-soft border border-warning/30 text-on-warning-soft text-body-sm flex flex-col gap-1">
                    <div className="inline-flex items-center gap-xs font-semibold">
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        warning
                      </span>
                      <span>Authenticity Fact-Check Alert</span>
                    </div>
                    {bulletCheck.warnings.map((w) => (
                      <span key={w}>{w}</span>
                    ))}
                  </div>
                )
              )}
              {rewriteError && (
                <div className="p-sm rounded-md bg-error-soft text-on-error-soft text-body-sm">
                  {rewriteError}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-sm">
                <button
                  type="button"
                  onClick={() => {
                    const nextExps = resumeDraft.experiences.map((exp, i) =>
                      i === 0 ? { ...exp, bullets: [suggestedBullet, ...exp.bullets.slice(1)] } : exp
                    );
                    updateResumeDraft({ primaryBullet: suggestedBullet, experiences: nextExps });
                  }}
                  className="px-lg py-xs rounded-md bg-primary text-on-primary hover:bg-primary-hover text-label-md cursor-pointer"
                >
                  Accept Suggestion
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateResumeDraft({ primaryBullet: 'Worked with Excel for college project.' })
                  }
                  className="px-lg py-xs rounded-md border border-outline text-on-error-soft hover:bg-error-soft text-label-md cursor-pointer"
                >
                  Reject
                </button>
                <button
                  type="button"
                  disabled={rewriting}
                  onClick={() => void handleRefreshRewrite()}
                  className="px-lg py-xs rounded-md bg-surface-subtle text-on-primary-soft hover:bg-primary-soft text-label-md cursor-pointer disabled:opacity-60"
                >
                  {rewriting ? 'Reframing...' : 'New Suggestion'}
                </button>
              </div>
            </article>

            {/* Experience Editor */}
            <article className="bg-surface-card border border-outline rounded-lg p-xl shadow-sm flex flex-col gap-md">
              <h2 className="font-headline text-headline-sm text-on-surface">Experience Entries</h2>
              {resumeDraft.experiences.map((exp) => (
                <div key={exp.id} className="p-md rounded-md bg-surface border border-outline flex justify-between gap-sm">
                  <div className="text-body-sm">
                    <p className="font-semibold text-on-surface">{exp.title}</p>
                    <ul className="list-disc pl-lg text-on-surface-secondary">
                      {exp.bullets.map((b, i) => (
                        <li key={`${exp.id}-${i}`}>{b}</li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveExperience(exp.id)}
                    className="text-label-sm text-on-error-soft hover:underline self-start cursor-pointer shrink-0"
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className="grid grid-cols-1 gap-xs pt-xs border-t border-outline">
                <input
                  type="text"
                  value={newExpTitle}
                  onChange={(e) => setNewExpTitle(e.target.value)}
                  placeholder="Role or project title"
                  className="rounded-md border border-outline bg-surface px-md py-xs text-body-sm"
                />
                <input
                  type="text"
                  value={newExpBullet}
                  onChange={(e) => setNewExpBullet(e.target.value)}
                  placeholder="Factual bullet describing your work"
                  className="rounded-md border border-outline bg-surface px-md py-xs text-body-sm"
                />
                <button
                  type="button"
                  onClick={handleAddExperience}
                  className="w-fit px-md py-xs rounded-md bg-surface-subtle hover:bg-primary-soft text-label-md text-on-primary-soft cursor-pointer"
                >
                  + Add Experience
                </button>
              </div>
            </article>

            {/* Projects Editor (Verified vs Unverified separated) */}
            <article className="bg-surface-card border border-outline rounded-lg p-xl shadow-sm flex flex-col gap-md">
              <div className="flex items-center justify-between gap-sm flex-wrap">
                <h2 className="font-headline text-headline-sm text-on-surface">
                  Projects (Verified vs Self-Reported)
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    updateResumeDraft({
                      projectsAboveEducation: !resumeDraft.projectsAboveEducation,
                    })
                  }
                  className="text-label-sm text-primary hover:underline cursor-pointer"
                >
                  {resumeDraft.projectsAboveEducation
                    ? 'Move Education Above Projects'
                    : 'Move Projects Above Education'}
                </button>
              </div>

              {resumeDraft.projects.map((proj) => (
                <div
                  key={proj.id}
                  className="p-md rounded-md bg-surface border border-outline flex justify-between gap-sm"
                >
                  <div className="text-body-sm min-w-0">
                    <div className="flex items-center gap-xs flex-wrap">
                      <span className="font-semibold text-on-surface">{proj.title}</span>
                      <span
                        className={`px-xs py-0.5 rounded text-label-sm ${
                          proj.verified
                            ? 'bg-success-soft text-on-success-soft'
                            : 'bg-surface-subtle text-on-surface-secondary'
                        }`}
                      >
                        {proj.verified ? 'Verified' : 'Unverified'}
                      </span>
                    </div>
                    <p className="text-on-surface-secondary">{proj.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveProject(proj.id)}
                    className="text-label-sm text-on-error-soft hover:underline self-start cursor-pointer shrink-0"
                  >
                    Remove
                  </button>
                </div>
              ))}

              <div className="grid grid-cols-1 gap-xs pt-xs border-t border-outline">
                <input
                  type="text"
                  value={newProjTitle}
                  onChange={(e) => setNewProjTitle(e.target.value)}
                  placeholder="Add self-reported project title"
                  className="rounded-md border border-outline bg-surface px-md py-xs text-body-sm"
                />
                <input
                  type="text"
                  value={newProjDesc}
                  onChange={(e) => setNewProjDesc(e.target.value)}
                  placeholder="Brief factual description"
                  className="rounded-md border border-outline bg-surface px-md py-xs text-body-sm"
                />
                <input
                  type="text"
                  value={newProjTech}
                  onChange={(e) => setNewProjTech(e.target.value)}
                  placeholder="Tools used (comma separated)"
                  className="rounded-md border border-outline bg-surface px-md py-xs text-body-sm"
                />
                <button
                  type="button"
                  onClick={handleAddUnverifiedProject}
                  className="w-fit px-md py-xs rounded-md bg-surface-subtle hover:bg-primary-soft text-label-md text-on-primary-soft cursor-pointer"
                >
                  + Add Project
                </button>
              </div>
            </article>

            {/* Education & Achievements Editor */}
            <article className="bg-surface-card border border-outline rounded-lg p-xl shadow-sm flex flex-col gap-md">
              <h2 className="font-headline text-headline-sm text-on-surface">
                Education &amp; Achievements
              </h2>
              {resumeDraft.education.map((edu) => (
                <div key={edu.id} className="flex items-center justify-between gap-sm text-body-sm">
                  <span className="text-on-surface">{edu.text}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveEducation(edu.id)}
                    className="text-label-sm text-on-error-soft hover:underline cursor-pointer shrink-0"
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className="flex gap-xs">
                <input
                  type="text"
                  value={newEduText}
                  onChange={(e) => setNewEduText(e.target.value)}
                  placeholder="Add education entry"
                  className="flex-1 min-w-0 rounded-md border border-outline bg-surface px-md py-xs text-body-sm"
                />
                <button
                  type="button"
                  onClick={handleAddEducation}
                  className="px-md py-xs rounded-md bg-surface-subtle text-label-md text-on-primary-soft cursor-pointer"
                >
                  Add
                </button>
              </div>

              <div className="pt-xs border-t border-outline flex flex-col gap-xs">
                {resumeDraft.achievements.map((ach, idx) => (
                  <div key={`${ach}-${idx}`} className="flex items-center justify-between gap-sm text-body-sm">
                    <span className="text-on-surface-secondary">• {ach}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveAchievement(idx)}
                      className="text-label-sm text-on-error-soft hover:underline cursor-pointer shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <div className="flex gap-xs">
                  <input
                    type="text"
                    value={newAchievement}
                    onChange={(e) => setNewAchievement(e.target.value)}
                    placeholder="Add factual achievement or honor"
                    className="flex-1 min-w-0 rounded-md border border-outline bg-surface px-md py-xs text-body-sm"
                  />
                  <button
                    type="button"
                    onClick={handleAddAchievement}
                    className="px-md py-xs rounded-md bg-surface-subtle text-label-md text-on-primary-soft cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>
            </article>

            {/* Saved Resume Versions */}
            <article className="bg-surface-card border border-outline rounded-lg p-xl shadow-sm flex flex-col gap-md">
              <h2 className="font-headline text-headline-sm text-on-surface">
                Saved Resume Versions
              </h2>
              <div className="flex gap-xs">
                <input
                  type="text"
                  value={snapshotLabel}
                  onChange={(e) => setSnapshotLabel(e.target.value)}
                  placeholder="Version label (e.g., Data Analyst v2)"
                  className="flex-1 min-w-0 rounded-md border border-outline bg-surface px-md py-xs text-body-sm"
                />
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveSnapshot()}
                  className="px-md py-xs rounded-md bg-primary text-on-primary text-label-md cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  Save Version
                </button>
              </div>
              {state.resumeVersions.length === 0 ? (
                <p className="text-body-sm text-on-surface-secondary">
                  No snapshots saved yet. Save versions to compare role-specific resumes.
                </p>
              ) : (
                <div className="flex flex-col gap-xs">
                  {state.resumeVersions.map((ver) => (
                    <div
                      key={ver.id}
                      className="p-sm rounded-md bg-surface border border-outline flex items-center justify-between gap-sm text-body-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-on-surface truncate">{ver.label}</p>
                        <p className="text-on-surface-secondary text-label-sm">
                          {ver.targetRole} • {ver.updatedAtLabel}
                        </p>
                      </div>
                      <div className="flex items-center gap-xs shrink-0">
                        <button
                          type="button"
                          onClick={() => void restoreResumeVersion(ver.id)}
                          className="text-label-sm text-primary hover:underline cursor-pointer"
                        >
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteResumeVersion(ver.id)}
                          className="text-label-sm text-on-error-soft hover:underline cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </section>

          {/* Right: Live Resume Preview */}
          <section className="lg:col-span-6 bg-surface-card border border-outline rounded-lg p-2xl shadow-md flex flex-col gap-lg print-full sticky top-24">
            <div className="border-b border-outline pb-lg">
              <h2 className="font-headline text-headline-lg text-on-surface">{resumeDraft.name}</h2>
              <p className="text-body-sm text-on-surface-secondary">
                {resumeDraft.email || state.userEmail} • Target Role: {state.targetRole}
              </p>
            </div>

            <div>
              <h3 className="font-headline text-label-md text-primary tracking-wide uppercase mb-xs">
                Professional Summary
              </h3>
              <p className="text-body-sm text-on-surface">{resumeDraft.summary}</p>
            </div>

            <div>
              <h3 className="font-headline text-label-md text-primary tracking-wide uppercase mb-xs">
                Skills
              </h3>
              <p className="text-body-sm text-on-surface">{resumeDraft.skillsLine}</p>
            </div>

            <div className="flex flex-col gap-sm">
              <h3 className="font-headline text-label-md text-primary tracking-wide uppercase">
                Experience
              </h3>
              {resumeDraft.experiences.map((exp) => (
                <div key={exp.id}>
                  <p className="text-label-lg text-on-surface">{exp.title}</p>
                  <ul className="list-disc pl-lg text-body-sm text-on-surface-secondary mt-xs flex flex-col gap-xs">
                    {exp.bullets.map((b, i) => (
                      <li key={`${exp.id}-prev-${i}`}>{b}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            {resumeDraft.projectsAboveEducation ? (
              <>
                {projectsPreviewSection}
                {educationPreviewSection}
              </>
            ) : (
              <>
                {educationPreviewSection}
                {projectsPreviewSection}
              </>
            )}
          </section>
        </div>
      </main>
    </WorkspaceShell>
  );
}

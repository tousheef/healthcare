import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  Database,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  createMasterItem,
  createUserAssignment,
  deleteMasterItem,
  deleteUserAssignment,
  fetchAdminUsersWithEmails,
  importOldClaim,
  normalizeUserPermissions,
  seedDefaultMasters,
  updateMasterItem,
  updateUserAccessApproval,
  updateUserAssignment,
  updateUserHospitalAssignment,
} from '../lib/claimsService';
import {
  formatAuthIdentifierForDisplay,
  normalizeAuthIdentifier,
} from '../lib/authIdentifier';
import {
  DEFAULT_USER_PERMISSIONS,
  type MasterCategory,
  type MasterItem,
  type UserAssignmentRecord,
  type UserClaimPermissions,
  type UserProfile,
} from '../types/claim';

interface MasterDataViewProps {
  masters: MasterItem[];
  userAssignments: UserAssignmentRecord[];
  loading: boolean;
  isAdmin: boolean;
  currentUserId: string;
  pendingUsersCount?: number;
  focusUsersTrigger?: number;
}

type MasterTab = MasterCategory | 'USERS' | 'OLD_CLAIMS';

const CATEGORIES: Array<{
  id: MasterCategory;
  label: string;
  singular: string;
  roleHint: string;
  codeLabel: string;
  codePlaceholder: string;
  icon: typeof Building2;
}> = [
  {
    id: 'INSURANCE',
    label: 'Insurance Companies',
    singular: 'Insurance Company',
    roleHint: 'Used in Patient Entry & as Receiver on A4 Final Approval Print',
    codeLabel: 'IRDAI / Insurer Code',
    codePlaceholder: 'e.g. IRDAI-129',
    icon: ShieldCheck,
  },
  {
    id: 'TPA',
    label: 'TPA Master',
    singular: 'TPA',
    roleHint: 'Used in Patient Entry & as Receiver on A4 Final Approval Print',
    codeLabel: 'TPA Reg. Code',
    codePlaceholder: 'e.g. IRDAI-TPA-003',
    icon: Users,
  },
  {
    id: 'HOSPITAL',
    label: 'Hospital Master',
    singular: 'Hospital',
    roleHint: 'Used in Patient Entry, Sender Letterhead, & TPA/Insurance mapping',
    codeLabel: 'ROHINI / Hospital ID',
    codePlaceholder: 'e.g. ROHINI-DEL-44102',
    icon: Building2,
  },
  {
    id: 'DOCTOR',
    label: 'Doctor Master',
    singular: 'Doctor',
    roleHint: 'Used in Patient & Claim Entry (Attending Doctor / Consultant)',
    codeLabel: 'Medical Council / Reg. No.',
    codePlaceholder: 'e.g. MCI-77492',
    icon: Stethoscope,
  },
  {
    id: 'TREATMENT',
    label: 'Treatment & Procedure',
    singular: 'Treatment / Procedure',
    roleHint: 'Mapped to Primary Diagnosis for auto-suggestions in Pre-Auth & Claim Entry',
    codeLabel: 'CPT / Procedure Code',
    codePlaceholder: 'e.g. CPT-47562',
    icon: Stethoscope,
  },
  {
    id: 'DIAGNOSIS',
    label: 'Primary Diagnosis',
    singular: 'Primary Diagnosis',
    roleHint: 'Standardized clinical diagnosis options for Patient & Claim Entry',
    codeLabel: 'ICD-10 / Code',
    codePlaceholder: 'e.g. ICD-K80.0',
    icon: Stethoscope,
  },
];

export function MasterDataView({
  masters,
  userAssignments,
  loading,
  isAdmin,
  currentUserId,
  pendingUsersCount = 0,
  focusUsersTrigger = 0,
}: MasterDataViewProps) {
  const [activeTab, setActiveTab] = useState<MasterTab>(
    focusUsersTrigger > 0 ? 'USERS' : 'INSURANCE',
  );

  // Master item form state
  const [editingMasterId, setEditingMasterId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [mappedInsurers, setMappedInsurers] = useState<string[]>([]);
  const [mappedTpas, setMappedTpas] = useState<string[]>([]);
  const [mappedDiagnosis, setMappedDiagnosis] = useState<string[]>([]);

  const diagnosisMasterNames = useMemo(
    () =>
      Array.from(
        new Set(masters.filter((m) => m.category === 'DIAGNOSIS').map((m) => m.name)),
      ).sort((a, b) => a.localeCompare(b)),
    [masters],
  );

  function toggleMappedDiagnosis(diag: string) {
    setMappedDiagnosis((prev) =>
      prev.includes(diag) ? prev.filter((d) => d !== diag) : [...prev, diag],
    );
  }

  // User assignment state
  const [registeredUsers, setRegisteredUsers] = useState<UserProfile[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userDraftHospitals, setUserDraftHospitals] = useState<Record<string, string>>({});
  const [userDraftRoles, setUserDraftRoles] = useState<Record<string, 'coordinator' | 'admin'>>({});
  const [userDraftPermissions, setUserDraftPermissions] = useState<
    Record<string, UserClaimPermissions>
  >({});
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

  const [editingAssignmentId, setEditingAssignmentId] = useState<string | null>(null);
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffHospital, setStaffHospital] = useState('');
  const [staffRole, setStaffRole] = useState<'coordinator' | 'admin'>('coordinator');
  const [staffPermissions, setStaffPermissions] = useState<UserClaimPermissions>({
    ...DEFAULT_USER_PERMISSIONS,
  });

  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const activeCategory: MasterCategory | null =
    activeTab === 'USERS' || activeTab === 'OLD_CLAIMS' ? null : (activeTab as MasterCategory);
  const meta = activeCategory ? CATEGORIES.find((c) => c.id === activeCategory)! : null;

  const hospitalMasterNames = useMemo(
    () =>
      Array.from(
        new Set(masters.filter((m) => m.category === 'HOSPITAL').map((m) => m.name)),
      ).sort((a, b) => a.localeCompare(b)),
    [masters],
  );

  const insurerMasterNames = useMemo(
    () =>
      Array.from(
        new Set([
          ...masters.filter((m) => m.category === 'INSURANCE').map((m) => m.name),
          ...mappedInsurers,
        ]),
      ).sort((a, b) => a.localeCompare(b)),
    [masters, mappedInsurers],
  );

  const tpaMasterNames = useMemo(
    () =>
      Array.from(
        new Set([
          ...masters.filter((m) => m.category === 'TPA').map((m) => m.name),
          ...mappedTpas,
        ]),
      ).sort((a, b) => a.localeCompare(b)),
    [masters, mappedTpas],
  );

  const loadRegisteredUsers = useCallback(async () => {
    if (!isAdmin) return;
    setUsersLoading(true);
    try {
      const list = await fetchAdminUsersWithEmails(currentUserId);
      list.sort((a, b) => a.displayName.localeCompare(b.displayName));
      setRegisteredUsers(list);
      const hospMap: Record<string, string> = {};
      const roleMap: Record<string, 'coordinator' | 'admin'> = {};
      const permMap: Record<string, UserClaimPermissions> = {};
      for (const u of list) {
        hospMap[u.uid] = u.assignedHospital || '';
        roleMap[u.uid] = u.role;
        permMap[u.uid] = normalizeUserPermissions(u.permissions);
      }
      setUserDraftHospitals(hospMap);
      setUserDraftRoles(roleMap);
      setUserDraftPermissions(permMap);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load registered users.',
      });
    } finally {
      setUsersLoading(false);
    }
  }, [isAdmin, currentUserId]);

  useEffect(() => {
    if (focusUsersTrigger > 0 && isAdmin) {
      setActiveTab('USERS');
    }
  }, [focusUsersTrigger, isAdmin]);

  useEffect(() => {
    if (activeTab === 'USERS' && isAdmin) {
      loadRegisteredUsers();
    }
  }, [activeTab, isAdmin, focusUsersTrigger, pendingUsersCount, loadRegisteredUsers]);

  const filteredItems = useMemo(
    () =>
      activeCategory
        ? masters
            .filter((m) => m.category === activeCategory)
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    [masters, activeCategory],
  );

  const counts = useMemo(() => {
    const map: Record<MasterCategory, number> = {
      INSURANCE: 0,
      TPA: 0,
      HOSPITAL: 0,
      DOCTOR: 0,
      DIAGNOSIS: 0,
      TREATMENT: 0,
    };
    for (const m of masters) {
      if (map[m.category] !== undefined) map[m.category] += 1;
    }
    return map;
  }, [masters]);

  // Bulk Import Helper
  function downloadTemplate() {
    let headers = '';
    let sample = '';
    let filename = '';

    if (activeTab === 'OLD_CLAIMS') {
      filename = 'old_claims_import_template.csv';
      headers = 'claimNumber,patientId,patientName,hospital,attendingDoctor,insuranceCompany,tpaName,diagnosis,admissionDate,estimatedClaimAmount,finalBillAmount,settledAmount,status,utrReference\n';
      sample = 'CLM-2026-9901,UHID-44910,Rajesh Kumar,Apollo Hospital Delhi,Dr. Mehta,Star Health Insurance,Medi Assist TPA,Acute Appendicitis,2026-06-01,150000,140000,135000,SETTLEMENT_RECORDED,UTR-99882211\n';
    } else if (activeTab === 'USERS') {
      filename = 'staff_users_import_template.csv';
      headers = 'name,email,phone,assignedHospital,role\n';
      sample = 'Dr. Sharma,sharma@hospital.com,9876543210,Apollo Hospital Delhi,coordinator\n';
    } else if (activeCategory === 'INSURANCE') {
      filename = 'insurance_masters_import_template.csv';
      headers = 'name,code,contactPerson,address,phone,email\n';
      sample = 'Star Health Insurance,IRDAI-123,Claim Desk,Chennai HO,044-28288800,support@starhealth.in\n';
    } else if (activeCategory === 'TPA') {
      filename = 'tpa_masters_import_template.csv';
      headers = 'name,code,contactPerson,address,phone,email\n';
      sample = 'Medi Assist TPA,TPA-001,Support Team,Bangalore,080-69190000,info@mediassist.in\n';
    } else if (activeCategory === 'HOSPITAL') {
      filename = 'hospital_masters_import_template.csv';
      headers = 'name,code,contactPerson,address,phone,email\n';
      sample = 'Apollo Hospital,ROHINI-DEL-101,Billing Dept,New Delhi,011-26925858,billing@apollo.com\n';
    } else if (activeCategory === 'DIAGNOSIS') {
      filename = 'diagnosis_masters_import_template.csv';
      headers = 'name,code,contactPerson,address,phone,email\n';
      sample = 'Acute Appendicitis,ICD-K35,General Surgery,-,-,-\n';
    } else {
      return;
    }

    const blob = new Blob([headers + sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  async function handleBulkUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !isAdmin) return;
    setSaving(true);
    setFeedback(null);

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        if (!text) throw new Error('Empty file uploaded.');
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length < 2) throw new Error('File must contain a header row and at least one data row.');

        const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
        let importedCount = 0;

        for (let i = 1; i < lines.length; i++) {
          const vals = lines[i].split(',').map((v) => v.trim());
          if (vals.length === 0 || !vals[0]) continue;

          if (activeTab === 'OLD_CLAIMS') {
            const claimNumber = vals[0] || '';
            const patientId = vals[1] || 'UHID-DEFAULT';
            const patientName = vals[2] || 'Patient Name';
            const hospital = vals[3] || 'Default Hospital';
            const attendingDoctor = vals[4] || 'Dr. Default';
            const insuranceCompany = vals[5] || 'Default Insurance';
            const tpaName = vals[6] || 'Default TPA';
            const diagnosis = vals[7] || 'General Diagnosis';
            const admissionDate = vals[8] || new Date().toISOString().slice(0, 10);
            const estimatedClaimAmount = parseFloat(vals[9]) || 50000;
            const finalBillAmount = parseFloat(vals[10]) || 50000;
            const settledAmount = parseFloat(vals[11]) || 0;
            const status = (vals[12] ? vals[12].toUpperCase() : 'SETTLEMENT_PENDING') as any;
            const utrReference = vals[13] || '';

            await importOldClaim(currentUserId, {
              claimNumber,
              patientId,
              patientName,
              hospital,
              attendingDoctor,
              insuranceCompany,
              tpaName,
              diagnosis,
              admissionDate,
              estimatedClaimAmount,
              finalBillAmount,
              settledAmount,
              status,
              utrReference,
            });
            importedCount++;
          } else if (activeTab === 'USERS') {
            const name = vals[0] || 'Staff Member';
            const email = vals[1] || '';
            const phone = vals[2] || '';
            const assignedHospital = vals[3] || '';
            const role = (vals[4] === 'admin' ? 'admin' : 'coordinator') as 'admin' | 'coordinator';

            if (email) {
              await createUserAssignment(currentUserId, {
                name,
                email,
                phone,
                assignedHospital,
                role,
                permissions: role === 'admin' ? { canView: true, canUpdate: true, canDelete: true } : { ...DEFAULT_USER_PERMISSIONS },
              });
              importedCount++;
            }
          } else if (activeCategory) {
            const name = vals[0] || '';
            const code = vals[1] || '';
            const contactPerson = vals[2] || '';
            const address = vals[3] || '';
            const phone = vals[4] || '';
            const email = vals[5] || '';

            if (name) {
              await createMasterItem(currentUserId, {
                category: activeCategory,
                name,
                code,
                contactPerson,
                address,
                phone,
                email,
                mappedInsurers: [],
                mappedTpas: [],
              });
              importedCount++;
            }
          }
        }

        setFeedback({
          type: 'ok',
          text: `Successfully imported ${importedCount} records.`,
        });
        if (activeTab === 'USERS') {
          await loadRegisteredUsers();
        }
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Unable to parse and import file.',
        });
      } finally {
        setSaving(false);
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  }

  function resetMasterForm() {
    setEditingMasterId(null);
    setName('');
    setCode('');
    setContactPerson('');
    setAddress('');
    setPhone('');
    setEmail('');
    setMappedInsurers([]);
    setMappedTpas([]);
    setMappedDiagnosis([]);
  }

  function startEditMaster(item: MasterItem) {
    setEditingMasterId(item.id);
    setName(item.name);
    setCode(item.code || '');
    setContactPerson(item.contactPerson || '');
    setAddress(item.address || '');
    setPhone(item.phone || '');
    setEmail(item.email || '');
    setMappedInsurers(item.mappedInsurers || []);
    setMappedTpas(item.mappedTpas || []);
    setMappedDiagnosis(item.mappedDiagnosis || []);
    setFeedback(null);
  }

  function resetStaffForm() {
    setEditingAssignmentId(null);
    setStaffName('');
    setStaffEmail('');
    setStaffPhone('');
    setStaffHospital('');
    setStaffRole('coordinator');
    setStaffPermissions({ ...DEFAULT_USER_PERMISSIONS });
  }

  function startEditAssignment(asg: UserAssignmentRecord) {
    setEditingAssignmentId(asg.id);
    setStaffName(asg.name);
    setStaffEmail(formatAuthIdentifierForDisplay(asg.email));
    setStaffPhone(asg.phone || '');
    setStaffHospital(asg.assignedHospital || '');
    setStaffRole(asg.role || 'coordinator');
    setStaffPermissions(normalizeUserPermissions(asg.permissions));
    setFeedback(null);
  }

  function toggleMappedInsurer(insName: string) {
    setMappedInsurers((prev) =>
      prev.includes(insName) ? prev.filter((i) => i !== insName) : [...prev, insName],
    );
  }

  function toggleMappedTpa(tpaName: string) {
    setMappedTpas((prev) =>
      prev.includes(tpaName) ? prev.filter((t) => t !== tpaName) : [...prev, tpaName],
    );
  }

  async function handleSaveMaster(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin || !activeCategory || !meta || !name.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        name,
        code,
        contactPerson,
        address,
        phone,
        email,
        mappedInsurers: activeCategory === 'HOSPITAL' ? mappedInsurers : [],
        mappedTpas: activeCategory === 'HOSPITAL' ? mappedTpas : [],
        mappedDiagnosis: activeCategory === 'TREATMENT' ? mappedDiagnosis : [],
      };
      if (editingMasterId) {
        await updateMasterItem(editingMasterId, activeCategory, payload);
        setFeedback({ type: 'ok', text: `${meta.singular} updated in Master Data.` });
      } else {
        await createMasterItem(currentUserId, {
          category: activeCategory,
          ...payload,
        });
        setFeedback({ type: 'ok', text: `${meta.singular} added to Master Data.` });
      }
      resetMasterForm();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save master entry.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteMaster(item: MasterItem) {
    if (!isAdmin) return;
    setFeedback(null);
    try {
      await deleteMasterItem(item.id);
      if (editingMasterId === item.id) resetMasterForm();
      setFeedback({ type: 'ok', text: `Removed "${item.name}" from Master Data.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete master entry.',
      });
    }
  }

  async function handleSaveStaffAssignment(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin || !staffName.trim() || !staffEmail.trim()) return;
    setFeedback(null);
    let normalized;
    try {
      normalized = normalizeAuthIdentifier(staffEmail);
    } catch (validationErr) {
      setFeedback({
        type: 'err',
        text:
          validationErr instanceof Error
            ? validationErr.message
            : 'Please enter a valid Login ID or Email.',
      });
      return;
    }
    setSaving(true);
    const normalizedEmail = normalized.authEmail;
    const displayId = normalized.displayIdentifier;
    const effectivePerms: UserClaimPermissions =
      staffRole === 'admin'
        ? { canView: true, canUpdate: true, canDelete: true }
        : normalizeUserPermissions(staffPermissions);
    try {
      if (editingAssignmentId) {
        await updateUserAssignment(editingAssignmentId, {
          name: staffName,
          email: normalizedEmail,
          phone: staffPhone,
          assignedHospital: staffHospital,
          role: staffRole,
          permissions: effectivePerms,
        });
      } else {
        await createUserAssignment(currentUserId, {
          name: staffName,
          email: normalizedEmail,
          phone: staffPhone,
          assignedHospital: staffHospital,
          role: staffRole,
          permissions: effectivePerms,
        });
      }

      // Sync matching registered user profile if already logged in before
      const matchedUser = registeredUsers.find(
        (u) => (u.email || '').toLowerCase() === normalizedEmail,
      );
      if (matchedUser) {
        await updateUserHospitalAssignment(matchedUser.uid, {
          assignedHospital: staffHospital,
          role: staffRole,
          displayName: staffName,
          permissions: effectivePerms,
        });
        await loadRegisteredUsers();
      }

      setFeedback({
        type: 'ok',
        text: editingAssignmentId
          ? `Updated hospital assignment for ${displayId}.`
          : `Saved hospital assignment for ${displayId}.`,
      });
      resetStaffForm();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save staff hospital assignment.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteAssignment(asg: UserAssignmentRecord) {
    if (!isAdmin) return;
    setFeedback(null);
    try {
      await deleteUserAssignment(asg.id);
      if (editingAssignmentId === asg.id) resetStaffForm();
      setFeedback({
        type: 'ok',
        text: `Removed assignment for ${formatAuthIdentifierForDisplay(asg.email)}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete assignment.',
      });
    }
  }

  async function handleUpdateRegisteredUser(u: UserProfile) {
    if (!isAdmin) return;
    const nextHosp = userDraftHospitals[u.uid] ?? '';
    const nextRole = userDraftRoles[u.uid] ?? u.role;
    const nextPerms: UserClaimPermissions =
      nextRole === 'admin'
        ? { canView: true, canUpdate: true, canDelete: true }
        : normalizeUserPermissions(userDraftPermissions[u.uid] ?? u.permissions);
    setSavingUserId(u.uid);
    setFeedback(null);
    try {
      await updateUserHospitalAssignment(u.uid, {
        assignedHospital: nextHosp,
        role: nextRole,
        permissions: nextPerms,
      });

      // Also sync matching userAssignment record if present
      const userEmailLower = (u.email || '').toLowerCase();
      if (userEmailLower) {
        const matchedAsg = userAssignments.find(
          (a) => a.email.toLowerCase() === userEmailLower,
        );
        if (matchedAsg) {
          await updateUserAssignment(matchedAsg.id, {
            name: matchedAsg.name,
            email: matchedAsg.email,
            phone: matchedAsg.phone,
            assignedHospital: nextHosp,
            role: nextRole,
            permissions: nextPerms,
          });
        }
      }

      await loadRegisteredUsers();
      setFeedback({
        type: 'ok',
        text: `Updated access & permissions for ${u.displayName}${nextHosp ? ` (${nextHosp})` : ''}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update user hospital assignment.',
      });
    } finally {
      setSavingUserId(null);
    }
  }

  async function handleAccessDecision(
    u: UserProfile,
    decision: 'APPROVED' | 'REJECTED',
  ) {
    if (!isAdmin) return;
    const draftHosp = userDraftHospitals[u.uid] ?? u.assignedHospital ?? '';
    const draftRole = userDraftRoles[u.uid] ?? u.role;
    const draftPerms: UserClaimPermissions =
      draftRole === 'admin'
        ? { canView: true, canUpdate: true, canDelete: true }
        : normalizeUserPermissions(userDraftPermissions[u.uid] ?? u.permissions);
    setSavingUserId(u.uid);
    setFeedback(null);
    try {
      await updateUserAccessApproval(u.uid, {
        accessStatus: decision,
        assignedHospital: draftHosp,
        role: draftRole,
        permissions: draftPerms,
      });

      const userEmailLower = (u.email || '').toLowerCase();
      if (decision === 'APPROVED' && userEmailLower) {
        const matchedAsg = userAssignments.find(
          (a) => a.email.toLowerCase() === userEmailLower,
        );
        if (matchedAsg) {
          await updateUserAssignment(matchedAsg.id, {
            name: matchedAsg.name,
            email: matchedAsg.email,
            phone: matchedAsg.phone,
            assignedHospital: draftHosp,
            role: draftRole,
            permissions: draftPerms,
          });
        }
      }

      await loadRegisteredUsers();
      setFeedback({
        type: 'ok',
        text:
          decision === 'APPROVED'
            ? `Approved login access for ${u.displayName}${draftHosp ? ` (${draftHosp})` : ''}.`
            : `Declined login access for ${u.displayName}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update login request.',
      });
    } finally {
      setSavingUserId(null);
    }
  }

  async function handleSeedDefaults() {
    if (!isAdmin || seeding) return;
    setSeeding(true);
    setFeedback(null);
    try {
      await seedDefaultMasters(currentUserId);
      setFeedback({
        type: 'ok',
        text: 'Default Insurance, TPA, Hospital, and Diagnosis masters loaded.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load default masters.',
      });
    } finally {
      setSeeding(false);
    }
  }

  const pendingUsers = useMemo(
    () => registeredUsers.filter((u) => u.accessStatus === 'PENDING'),
    [registeredUsers],
  );

  const nonPendingUsers = useMemo(
    () => registeredUsers.filter((u) => u.accessStatus !== 'PENDING'),
    [registeredUsers],
  );

  const registeredEmailSet = useMemo(
    () =>
      new Set(
        registeredUsers
          .map((u) => (u.email || '').toLowerCase())
          .filter((e) => e.length > 0),
      ),
    [registeredUsers],
  );

  return (
    <div className="space-y-6">
      {/* Header & Category Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Master Data &amp; Access Directory</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage Insurance Companies, TPAs, Hospitals (with TPA/Insurer mapping), Primary Diagnoses, and User Hospital Assignments.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={downloadTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Download CSV Template
                </button>
                <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap">
                  <span>Bulk Upload CSV</span>
                  <input
                    type="file"
                    accept=".csv,.txt"
                    onChange={handleBulkUpload}
                    className="hidden"
                  />
                </label>
              </>
            )}
            {isAdmin && masters.length === 0 && (
              <button
                type="button"
                disabled={seeding}
                onClick={handleSeedDefaults}
                className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5" />
                {seeding ? 'Loading...' : 'Load Defaults'}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const active = activeTab === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setActiveTab(cat.id);
                  resetMasterForm();
                  setFeedback(null);
                }}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-slate-50 text-slate-900 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <Icon className={`w-4 h-4 ${active ? 'text-teal-100' : 'text-teal-700'}`} />
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      active ? 'text-teal-100' : 'text-slate-600'
                    }`}
                  >
                    {counts[cat.id]} entries
                  </span>
                </div>
                <div className="text-sm font-semibold">{cat.label}</div>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              setActiveTab('USERS');
              resetMasterForm();
              setFeedback(null);
            }}
            className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
              activeTab === 'USERS'
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-slate-50 text-slate-900 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <UserCheck
                className={`w-4 h-4 ${activeTab === 'USERS' ? 'text-teal-100' : 'text-teal-700'}`}
              />
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  activeTab === 'USERS' ? 'text-teal-100' : 'text-slate-600'
                }`}
              >
                {pendingUsersCount > 0
                  ? `${pendingUsersCount} pending`
                  : `${userAssignments.length} staff`}
              </span>
            </div>
            <div className="text-sm font-semibold">Users &amp; Hospital Access</div>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('OLD_CLAIMS');
              resetMasterForm();
              setFeedback(null);
            }}
            className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
              activeTab === 'OLD_CLAIMS'
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-slate-50 text-slate-900 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <Database
                className={`w-4 h-4 ${activeTab === 'OLD_CLAIMS' ? 'text-teal-100' : 'text-teal-700'}`}
              />
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  activeTab === 'OLD_CLAIMS' ? 'text-teal-100' : 'text-slate-600'
                }`}
              >
                Bulk Loader
              </span>
            </div>
            <div className="text-sm font-semibold">Old Claims Bulk Import</div>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {activeTab === 'OLD_CLAIMS' ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div>
            <h2 className="text-base font-bold text-slate-900">Historical / Old Claims Bulk Loader</h2>
            <p className="text-xs text-slate-500 mt-1">
              Import past claims in bulk by uploading a CSV file. Each row will be created as a claim record with specified status, bill amount, and settlement details.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Step 1: Download Template</h3>
              <p className="text-xs text-slate-600">
                Download the CSV template containing required columns (claimNumber, patientId, patientName, hospital, attendingDoctor, insuranceCompany, tpaName, diagnosis, admissionDate, estimatedClaimAmount, finalBillAmount, settledAmount, status, utrReference).
              </p>
              <button
                type="button"
                onClick={downloadTemplate}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg shadow-sm cursor-pointer"
              >
                Download Old Claims CSV Template
              </button>
            </div>

            <div className="p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Step 2: Upload CSV File</h3>
              <p className="text-xs text-slate-600">
                Select and upload your completed CSV file. The portal will automatically parse and bulk import all valid old claims into the database.
              </p>
              <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg shadow-sm cursor-pointer">
                <span>Upload Old Claims CSV</span>
                <input
                  type="file"
                  accept=".csv,.txt"
                  onChange={handleBulkUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <h4 className="text-xs font-semibold text-slate-800 mb-2">Supported Status Values:</h4>
            <div className="flex flex-wrap gap-2 text-xs text-slate-600 font-mono">
              <span className="bg-slate-100 px-2 py-1 rounded">PATIENT_ENTRY</span>
              <span className="bg-slate-100 px-2 py-1 rounded">PRE_AUTH_PENDING</span>
              <span className="bg-slate-100 px-2 py-1 rounded">PRE_AUTH_APPROVED</span>
              <span className="bg-slate-100 px-2 py-1 rounded">DISCHARGE_BILLING</span>
              <span className="bg-slate-100 px-2 py-1 rounded">FINAL_APPROVAL_APPROVED</span>
              <span className="bg-slate-100 px-2 py-1 rounded">SETTLEMENT_PENDING</span>
              <span className="bg-slate-100 px-2 py-1 rounded">SETTLEMENT_RECORDED</span>
              <span className="bg-slate-100 px-2 py-1 rounded">CASHLESS_WITHDRAWN</span>
              <span className="bg-slate-100 px-2 py-1 rounded">DENIED</span>
              <span className="bg-slate-100 px-2 py-1 rounded">CLOSED</span>
            </div>
          </div>
        </div>
      ) : activeTab === 'USERS' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Staff Assignment Form */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
            <div className="border-b border-slate-200 pb-3 mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {editingAssignmentId ? 'Edit Staff Hospital Assignment' : 'Assign User to Hospital'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Coordinators assigned to a hospital only view &amp; manage claims for that hospital.
                </p>
              </div>
              {editingAssignmentId && (
                <button
                  type="button"
                  onClick={resetStaffForm}
                  className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
              )}
            </div>

            {!isAdmin ? (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
                Only an Administrator can assign users to hospitals or change access roles.
              </div>
            ) : (
              <form onSubmit={handleSaveStaffAssignment} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Staff Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    placeholder="e.g. Priya Verma"
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Login ID or Email *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    placeholder="apollo_desk or staff@hospital.com"
                    value={staffEmail}
                    onChange={(e) => setStaffEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Phone / Desk Ext.
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      placeholder="+91-98..."
                      value={staffPhone}
                      onChange={(e) => setStaffPhone(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Access Role
                    </label>
                    <select
                      value={staffRole}
                      onChange={(e) =>
                        setStaffRole(e.target.value === 'admin' ? 'admin' : 'coordinator')
                      }
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                    >
                      <option value="coordinator">Hospital Coordinator</option>
                      <option value="admin">Administrator (All Hospitals)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Assigned Hospital {staffRole === 'coordinator' ? '*' : '(Optional for Admin)'}
                  </label>
                  <select
                    required={staffRole === 'coordinator'}
                    value={staffHospital}
                    onChange={(e) => setStaffHospital(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  >
                    <option value="">
                      {hospitalMasterNames.length === 0
                        ? 'Add hospitals in Hospital Master first'
                        : 'Select Hospital...'}
                    </option>
                    {hospitalMasterNames.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                  {hospitalMasterNames.length === 0 && (
                    <p className="text-[11px] text-amber-700 mt-1">
                      Please add hospitals in the Hospital Master tab so you can assign them here.
                    </p>
                  )}
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                  <div className="text-xs font-medium text-slate-700">
                    Claim Permissions (View · Update · Delete)
                  </div>
                  {staffRole === 'admin' ? (
                    <div className="text-[11px] text-slate-600">
                      Administrators automatically have full View, Update, and Delete permissions.
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={staffPermissions.canView}
                          onChange={(e) =>
                            setStaffPermissions((prev) => ({
                              ...prev,
                              canView: e.target.checked,
                            }))
                          }
                          className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                        />
                        <span>View</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={staffPermissions.canUpdate}
                          onChange={(e) =>
                            setStaffPermissions((prev) => ({
                              ...prev,
                              canUpdate: e.target.checked,
                            }))
                          }
                          className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                        />
                        <span>Update</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={staffPermissions.canDelete}
                          onChange={(e) =>
                            setStaffPermissions((prev) => ({
                              ...prev,
                              canDelete: e.target.checked,
                            }))
                          }
                          className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                        />
                        <span>Delete</span>
                      </label>
                    </div>
                  )}
                  <p className="text-[11px] text-slate-500">
                    Approved users can always log new patient claims via &ldquo;New Patient Claim&rdquo;.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={saving || !staffName.trim() || !staffEmail.trim()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  {saving
                    ? 'Saving...'
                    : editingAssignmentId
                      ? 'Save Assignment'
                      : 'Add Staff Assignment'}
                </button>
              </form>
            )}
          </div>

          {/* Right: Pending Requests + Registered Users + Staff Directory */}
          <div className="lg:col-span-7 space-y-6">
            {isAdmin && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Pending Login Requests ({pendingUsers.length})
                      </h2>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        New users remain blocked until you approve their request and assign a hospital.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={loadRegisteredUsers}
                    disabled={usersLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${usersLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>

                {usersLoading ? (
                  <div className="p-5 text-xs text-slate-500">Checking login requests...</div>
                ) : pendingUsers.length === 0 ? (
                  <div className="p-5 text-xs text-slate-500">
                    No pending login requests right now.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {pendingUsers.map((u) => {
                      const draftHosp = userDraftHospitals[u.uid] ?? u.assignedHospital ?? '';
                      const draftRole = userDraftRoles[u.uid] ?? u.role;
                      const draftPerms = normalizeUserPermissions(
                        userDraftPermissions[u.uid] ?? u.permissions,
                      );
                      return (
                        <div
                          key={u.uid}
                          className="px-5 py-4 bg-amber-50/40 flex flex-col gap-3"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 truncate">
                                {u.displayName}
                              </div>
                              <div className="text-xs font-mono text-slate-600 truncate">
                                {formatAuthIdentifierForDisplay(u.email) || u.uid}
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-amber-700">
                              Awaiting Approval
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={draftRole}
                              onChange={(e) =>
                                setUserDraftRoles((prev) => ({
                                  ...prev,
                                  [u.uid]: e.target.value === 'admin' ? 'admin' : 'coordinator',
                                }))
                              }
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                            >
                              <option value="coordinator">Coordinator</option>
                              <option value="admin">Admin</option>
                            </select>

                            <select
                              value={draftHosp}
                              onChange={(e) =>
                                setUserDraftHospitals((prev) => ({
                                  ...prev,
                                  [u.uid]: e.target.value,
                                }))
                              }
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg flex-1 min-w-[180px]"
                            >
                              <option value="">
                                {draftRole === 'admin'
                                  ? 'All Hospitals (Admin)'
                                  : 'Unassigned (Own Claims)'}
                              </option>
                              {hospitalMasterNames.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                              {draftHosp && !hospitalMasterNames.includes(draftHosp) && (
                                <option value={draftHosp}>{draftHosp}</option>
                              )}
                            </select>

                            <button
                              type="button"
                              disabled={savingUserId === u.uid}
                              onClick={() => handleAccessDecision(u, 'APPROVED')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {savingUserId === u.uid ? 'Updating...' : 'Approve'}
                            </button>

                            <button
                              type="button"
                              disabled={savingUserId === u.uid}
                              onClick={() => handleAccessDecision(u, 'REJECTED')}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Decline
                            </button>
                          </div>

                          {draftRole !== 'admin' && (
                            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 pt-0.5">
                              <span className="text-[11px] font-medium text-slate-500">
                                Permissions:
                              </span>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={draftPerms.canView}
                                  onChange={(e) =>
                                    setUserDraftPermissions((prev) => ({
                                      ...prev,
                                      [u.uid]: { ...draftPerms, canView: e.target.checked },
                                    }))
                                  }
                                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                                />
                                <span>View</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={draftPerms.canUpdate}
                                  onChange={(e) =>
                                    setUserDraftPermissions((prev) => ({
                                      ...prev,
                                      [u.uid]: { ...draftPerms, canUpdate: e.target.checked },
                                    }))
                                  }
                                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                                />
                                <span>Update</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={draftPerms.canDelete}
                                  onChange={(e) =>
                                    setUserDraftPermissions((prev) => ({
                                      ...prev,
                                      [u.uid]: { ...draftPerms, canDelete: e.target.checked },
                                    }))
                                  }
                                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                                />
                                <span>Delete</span>
                              </label>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {isAdmin && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Registered Portal Users ({nonPendingUsers.length})
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Manage hospital access, role, or approval status for existing portal users.
                    </p>
                  </div>
                </div>

                {usersLoading ? (
                  <div className="p-6 text-xs text-slate-500">Loading registered users...</div>
                ) : nonPendingUsers.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500">No approved or declined users yet.</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {nonPendingUsers.map((u) => {
                      const draftHosp = userDraftHospitals[u.uid] ?? u.assignedHospital ?? '';
                      const draftRole = userDraftRoles[u.uid] ?? u.role;
                      const savedPerms = normalizeUserPermissions(u.permissions);
                      const draftPerms = normalizeUserPermissions(
                        userDraftPermissions[u.uid] ?? u.permissions,
                      );
                      const permsDirty =
                        draftRole !== 'admin' &&
                        (draftPerms.canView !== savedPerms.canView ||
                          draftPerms.canUpdate !== savedPerms.canUpdate ||
                          draftPerms.canDelete !== savedPerms.canDelete);
                      const isDirty =
                        draftHosp !== (u.assignedHospital || '') ||
                        draftRole !== u.role ||
                        permsDirty;
                      const isProtectedAdmin =
                        u.uid === currentUserId ||
                        (u.email || '').toLowerCase() === 'tousheef@gmail.com';
                      const isDeclined = u.accessStatus === 'REJECTED';

                      return (
                        <div
                          key={u.uid}
                          className="px-5 py-3.5 flex flex-col gap-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 truncate">
                                {u.displayName}
                              </div>
                              <div className="text-xs font-mono text-slate-500 truncate">
                                {formatAuthIdentifierForDisplay(u.email) || u.uid}
                              </div>
                            </div>
                            <span
                              className={`text-xs font-medium shrink-0 ${
                                isDeclined ? 'text-red-700' : 'text-emerald-700'
                              }`}
                            >
                              {isDeclined ? 'Declined' : 'Approved'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={draftRole}
                              disabled={isProtectedAdmin}
                              onChange={(e) =>
                                setUserDraftRoles((prev) => ({
                                  ...prev,
                                  [u.uid]: e.target.value === 'admin' ? 'admin' : 'coordinator',
                                }))
                              }
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg disabled:opacity-60"
                            >
                              <option value="coordinator">Coordinator</option>
                              <option value="admin">Admin</option>
                            </select>

                            <select
                              value={draftHosp}
                              onChange={(e) =>
                                setUserDraftHospitals((prev) => ({
                                  ...prev,
                                  [u.uid]: e.target.value,
                                }))
                              }
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg flex-1 min-w-[180px]"
                            >
                              <option value="">
                                {draftRole === 'admin'
                                  ? 'All Hospitals (Admin)'
                                  : 'Unassigned (Own Claims)'}
                              </option>
                              {hospitalMasterNames.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                              {draftHosp && !hospitalMasterNames.includes(draftHosp) && (
                                <option value={draftHosp}>{draftHosp}</option>
                              )}
                            </select>

                            <button
                              type="button"
                              disabled={!isDirty || savingUserId === u.uid}
                              onClick={() => handleUpdateRegisteredUser(u)}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                                isDirty && savingUserId !== u.uid
                                  ? 'text-white bg-teal-700 hover:bg-teal-800 cursor-pointer'
                                  : 'text-slate-500 bg-slate-100 border border-slate-200 cursor-not-allowed'
                              }`}
                            >
                              {savingUserId === u.uid ? 'Saving...' : 'Save'}
                            </button>

                            {!isProtectedAdmin && (
                              <button
                                type="button"
                                disabled={savingUserId === u.uid}
                                onClick={() =>
                                  handleAccessDecision(u, isDeclined ? 'APPROVED' : 'REJECTED')
                                }
                                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                                  isDeclined
                                    ? 'text-teal-800 bg-teal-50 border-teal-200 hover:bg-teal-100'
                                    : 'text-red-700 bg-white border-red-200 hover:bg-red-50'
                                }`}
                              >
                                {isDeclined ? 'Approve' : 'Revoke'}
                              </button>
                            )}
                          </div>

                          {!isProtectedAdmin && draftRole !== 'admin' && (
                            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                              <span className="text-[11px] font-medium text-slate-500">
                                Permissions:
                              </span>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={draftPerms.canView}
                                  onChange={(e) =>
                                    setUserDraftPermissions((prev) => ({
                                      ...prev,
                                      [u.uid]: { ...draftPerms, canView: e.target.checked },
                                    }))
                                  }
                                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                                />
                                <span>View</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={draftPerms.canUpdate}
                                  onChange={(e) =>
                                    setUserDraftPermissions((prev) => ({
                                      ...prev,
                                      [u.uid]: { ...draftPerms, canUpdate: e.target.checked },
                                    }))
                                  }
                                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                                />
                                <span>Update</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={draftPerms.canDelete}
                                  onChange={(e) =>
                                    setUserDraftPermissions((prev) => ({
                                      ...prev,
                                      [u.uid]: { ...draftPerms, canDelete: e.target.checked },
                                    }))
                                  }
                                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                                />
                                <span>Delete</span>
                              </label>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Pre-Assigned Staff Directory ({userAssignments.length})
                </h2>
              </div>

              {userAssignments.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No staff hospital assignments saved yet. Use the form on the left to assign a user email to a hospital before or after they sign in.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {userAssignments.map((asg) => {
                    const isRegistered = registeredEmailSet.has(asg.email.toLowerCase());
                    const asgPerms = normalizeUserPermissions(asg.permissions);
                    return (
                      <div
                        key={asg.id}
                        className="px-5 py-3.5 flex items-start justify-between gap-4 hover:bg-slate-50 transition-colors"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {asg.name}
                            </span>
                            <span className="text-[11px] font-medium text-slate-700 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                              {asg.role === 'admin' ? 'Admin' : 'Coordinator'}
                            </span>
                            <span
                              className={`text-[11px] font-medium px-1.5 py-0.5 rounded border ${
                                isRegistered
                                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                                  : 'text-amber-800 bg-amber-50 border-amber-200'
                              }`}
                            >
                              {isRegistered ? 'Active Account' : 'Pending Sign-In'}
                            </span>
                          </div>
                          <div className="text-xs font-mono text-slate-600">
                            {formatAuthIdentifierForDisplay(asg.email)}
                            {asg.phone ? ` · Tel: ${asg.phone}` : ''}
                          </div>
                          <div className="text-xs text-teal-800 font-medium">
                            Assigned Hospital: {asg.assignedHospital || 'All / Unrestricted'}
                          </div>
                          <div className="text-[11px] text-slate-600">
                            Permissions:{' '}
                            {asg.role === 'admin'
                              ? 'Full Access (View · Update · Delete)'
                              : [
                                  asgPerms.canView ? 'View' : null,
                                  asgPerms.canUpdate ? 'Update' : null,
                                  asgPerms.canDelete ? 'Delete' : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || 'Claim Entry Only (No View/Update/Delete)'}
                          </div>
                        </div>

                        {isAdmin && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditAssignment(asg)}
                              className="p-1.5 text-slate-400 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition-colors cursor-pointer"
                              title={`Edit ${asg.name}`}
                              aria-label={`Edit ${asg.name}`}
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteAssignment(asg)}
                              className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                              title={`Remove ${asg.name}`}
                              aria-label={`Remove ${asg.name}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : meta ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Add / Edit Master Entry Form (Admin Only) */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
            <div className="border-b border-slate-200 pb-3 mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {editingMasterId ? `Edit ${meta.singular}` : `Add ${meta.singular}`}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{meta.roleHint}</p>
              </div>
              {editingMasterId && (
                <button
                  type="button"
                  onClick={resetMasterForm}
                  className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
              )}
            </div>

            {!isAdmin ? (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
                Only an Administrator can add, edit, or remove Master Data entries. You can select any saved master item while logging claims.
              </div>
            ) : (
              <form onSubmit={handleSaveMaster} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {meta.singular} Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    placeholder={`Enter ${meta.singular.toLowerCase()} name`}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {meta.codeLabel}
                    </label>
                    <input
                      type="text"
                      maxLength={64}
                      placeholder={meta.codePlaceholder}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {activeCategory === 'DIAGNOSIS' ? 'Specialty / Dept' : 'Desk / Contact Person'}
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      placeholder={
                        activeCategory === 'DIAGNOSIS'
                          ? 'e.g. Cardiology'
                          : 'e.g. Claims Processing Desk'
                      }
                      value={contactPerson}
                      onChange={(e) => setContactPerson(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                    />
                  </div>
                </div>

                {activeCategory !== 'DIAGNOSIS' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Full Office / Hospital Address (for A4 PDF Letter)
                      </label>
                      <textarea
                        rows={2}
                        maxLength={300}
                        placeholder="Street, Area, City, State, PIN Code"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Phone / Toll-Free
                        </label>
                        <input
                          type="text"
                          maxLength={40}
                          placeholder="+91-..."
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Claims Email
                        </label>
                        <input
                          type="email"
                          maxLength={120}
                          placeholder="claims@domain.com"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                        />
                      </div>
                    </div>
                  </>
                )}

                {activeCategory === 'HOSPITAL' && (
                  <div className="pt-2 border-t border-slate-200 space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-medium text-slate-700">
                          Empanelled Insurance Companies ({mappedInsurers.length} mapped)
                        </label>
                      </div>
                      {insurerMasterNames.length === 0 ? (
                        <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                          Add Insurance Companies first to map them to this hospital.
                        </div>
                      ) : (
                        <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-lg p-2.5 space-y-1.5 bg-slate-50/50">
                          {insurerMasterNames.map((ins) => (
                            <label
                              key={ins}
                              className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={mappedInsurers.includes(ins)}
                                onChange={() => toggleMappedInsurer(ins)}
                                className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                              />
                              <span className="truncate">{ins}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-medium text-slate-700">
                          Empanelled TPAs ({mappedTpas.length} mapped)
                        </label>
                      </div>
                      {tpaMasterNames.length === 0 ? (
                        <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                          Add TPAs first to map them to this hospital.
                        </div>
                      ) : (
                        <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-lg p-2.5 space-y-1.5 bg-slate-50/50">
                          {tpaMasterNames.map((tpa) => (
                            <label
                              key={tpa}
                              className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={mappedTpas.includes(tpa)}
                                onChange={() => toggleMappedTpa(tpa)}
                                className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                              />
                              <span className="truncate">{tpa}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Mapped insurers &amp; TPAs restrict dropdown options during claim entry for this hospital. Leave unchecked to allow all.
                    </p>
                  </div>
                )}

                {activeCategory === 'TREATMENT' && (
                  <div className="pt-2 border-t border-slate-200 space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-medium text-slate-700">
                          Mapped Primary Diagnoses ({mappedDiagnosis.length} mapped)
                        </label>
                      </div>
                      {diagnosisMasterNames.length === 0 ? (
                        <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                          Add Primary Diagnoses first to map this treatment/procedure.
                        </div>
                      ) : (
                        <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg p-2.5 space-y-1.5 bg-slate-50/50">
                          {diagnosisMasterNames.map((diag) => (
                            <label
                              key={diag}
                              className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={mappedDiagnosis.includes(diag)}
                                onChange={() => toggleMappedDiagnosis(diag)}
                                className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                              />
                              <span className="truncate">{diag}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Linking treatments to diagnoses auto-filters procedure suggestions when logging claims. Leave unchecked to show globally.
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={saving || !name.trim()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  {saving
                    ? 'Saving...'
                    : editingMasterId
                      ? `Save ${meta.singular}`
                      : `Add ${meta.singular}`}
                </button>
              </form>
            )}
          </div>

          {/* Right: Master List Table */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Saved {meta.label} ({filteredItems.length})
              </h2>
            </div>

            {loading ? (
              <div className="p-6 text-xs text-slate-500">Loading master directory...</div>
            ) : filteredItems.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500 space-y-2">
                <p>No {meta.label.toLowerCase()} added yet.</p>
                {isAdmin && (
                  <p>Use the form on the left to add entries, or click &ldquo;Load Default Indian Masters&rdquo; above.</p>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredItems.map((item) => (
                  <div
                    key={item.id}
                    className="px-5 py-3.5 flex items-start justify-between gap-4 hover:bg-slate-50 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">
                          {item.name}
                        </span>
                        {item.code && (
                          <span className="text-[11px] font-mono text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded">
                            {item.code}
                          </span>
                        )}
                      </div>
                      {item.contactPerson && (
                        <div className="text-xs text-slate-600">{item.contactPerson}</div>
                      )}
                      {item.address && (
                        <div className="text-xs text-slate-500">{item.address}</div>
                      )}
                      {(item.phone || item.email) && (
                        <div className="text-[11px] font-mono text-slate-500 flex flex-wrap gap-3">
                          {item.phone && <span>Tel: {item.phone}</span>}
                          {item.email && <span>Email: {item.email}</span>}
                        </div>
                      )}
                      {item.category === 'HOSPITAL' && (
                        <div className="pt-1 space-y-0.5 text-[11px] text-slate-600">
                          <div>
                            <span className="font-semibold text-slate-700">Mapped Insurers:</span>{' '}
                            {item.mappedInsurers && item.mappedInsurers.length > 0
                              ? item.mappedInsurers.join(', ')
                              : 'All Insurance Masters'}
                          </div>
                          <div>
                            <span className="font-semibold text-slate-700">Mapped TPAs:</span>{' '}
                            {item.mappedTpas && item.mappedTpas.length > 0
                              ? item.mappedTpas.join(', ')
                              : 'All TPA Masters'}
                          </div>
                        </div>
                      )}
                    </div>

                    {isAdmin && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditMaster(item)}
                          className="p-1.5 text-slate-400 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition-colors cursor-pointer"
                          title={`Edit ${item.name}`}
                          aria-label={`Edit ${item.name}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMaster(item)}
                          className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          title={`Remove ${item.name}`}
                          aria-label={`Remove ${item.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

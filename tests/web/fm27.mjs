import { formulaAnalysis } from "../../web/src/format.js";
const show = (t, strict) => { const a = formulaAnalysis(t, strict); let s = ""; for (let i = 0; i < t.length; i++) { const ch = a.repl.has(i) ? a.repl.get(i) : t[i]; s += a.marks[i] === "sub" ? "_" + ch : a.marks[i] === "sup" ? "^" + ch : ch; } return s; };
let fails = 0;
const eq = (t, want, strict) => { const got = show(t, strict); const ok = got === want; if (!ok) fails++; console.log((ok ? "ok   " : "FAIL ") + (strict ? "[strict] " : "") + JSON.stringify(t) + " -> " + got + (ok ? "" : "   (want " + want + ")")); };
// single word (explicit command)
const single = [
  ["Cu2SO42-", "Cu_2SO_4^2^-"], ["这个是硫酸亚铜Cu2SO42-", "这个是硫酸亚铜Cu_2SO_4^2^-"], ["加入Cu2SO42-溶液", "加入Cu_2SO_4^2^-溶液"],
  ["Cu2SO42－", "Cu_2SO_4^2^-"], ["Cu2SO４２-", "Cu_2SO_4^2^-"], ["Cu2SO42-（硫酸亚铜）", "Cu_2SO_4^2^-（硫酸亚铜）"],
  ["（Cu2SO42-）", "（Cu_2SO_4^2^-）"], ["(Cu2SO42-)", "(Cu_2SO_4^2^-)"], ["Ca（OH）2", "Ca（OH）_2"],
  ["Hg22+", "Hg_2^2^+"], ["UO22+", "UO_2^2^+"], ["Fe(CN)64-", "Fe(CN)_6^4^-"], ["[Fe(CN)6]4-", "[Fe(CN)_6]^4^-"], ["[Fe(CN)6]3−", "[Fe(CN)_6]^3^−"],
  ["O2-", "O^2^-"], ["S2-", "S^2^-"], ["N3-", "N_3^-"], ["I3-", "I_3^-"], ["O2+", "O_2^+"], ["Fe3+", "Fe^3^+"], ["Cu2+", "Cu^2^+"], ["Al3+", "Al^3^+"],
  ["SO42-", "SO_4^2^-"], ["PO43−", "PO_4^3^−"], ["HPO42-", "HPO_4^2^-"], ["Cr2O72-", "Cr_2O_7^2^-"], ["CO32-", "CO_3^2^-"], ["C2O42-", "C_2O_4^2^-"],
  ["S2O32-", "S_2O_3^2^-"], ["MnO4-", "MnO_4^-"], ["NO3-", "NO_3^-"], ["NO2-", "NO_2^-"], ["NH4+", "NH_4^+"], ["H3O+", "H_3O^+"], ["OH-", "OH^-"],
  ["Cu(NH3)42+", "Cu(NH_3)_4^2^+"], ["Co(NH3)63+", "Co(NH_3)_6^3^+"], ["Ru(bpy)32+", "Ru(bpy)_3^2^+"], ["Al(OH)4-", "Al(OH)_4^-"], ["Zn(OH)42-", "Zn(OH)_4^2^-"],
  ["[Ru(bpy)3]2+", "[Ru(bpy)_3]^2^+"], ["[Cu(NH3)4]SO4", "[Cu(NH_3)_4]SO_4"], ["K3[Fe(CN)6]", "K_3[Fe(CN)_6]"], ["K4[Fe(CN)6]", "K_4[Fe(CN)_6]"],
  ["(NH4)2SO4", "(NH_4)_2SO_4"], ["(NH4)2Fe(SO4)2·6H2O", "(NH_4)_2Fe(SO_4)_2·6H_2O"], ["Fe2(SO4)3", "Fe_2(SO_4)_3"], ["Ca3(PO4)2", "Ca_3(PO_4)_2"],
  ["Al2(SO4)3·18H2O", "Al_2(SO_4)_3·18H_2O"], ["CuSO4·5H2O", "CuSO_4·5H_2O"], ["CuSO4.5H2O", "CuSO_4·5H_2O"], ["MgCl2*6H2O", "MgCl_2·6H_2O"],
  ["CaSO4.0.5H2O", "CaSO_4·0.5H_2O"], ["Li0.5CoO2", "Li_0_._5CoO_2"], ["C30H47O12+", "C_3_0H_4_7O_1_2^+"], ["C30H45O12−", "C_3_0H_4_5O_1_2^−"],
  ["C6H5O73-", "C_6H_5O_7^3^-"], ["C60-", "C_6_0^-"], ["B12H122-", "B_1_2H_1_2^2^-"], ["C20H26N3O4+", "C_2_0H_2_6N_3O_4^+"], ["C12H22O11", "C_1_2H_2_2O_1_1"],
  ["[M+H]+", "[M+H]^+"], ["[M+2H]2+", "[M+2H]^2^+"], ["[M+Na]+", "[M+Na]^+"], ["DMSO-d6", "DMSO-d_6"], ["CDCl3", "CDCl_3"], ["2H2O", "2H_2O"], ["13C{1H}", "^1^3C{^1H}"],
  ["Fe3+NO3-Mg2+", "Fe^3^+NO_3^-Mg^2^+"], ["Fe3+/Fe2+", "Fe^3^+/Fe^2^+"], ["Ca2+-dependent", "Ca^2^+-dependent"], ["Na+/K+-ATPase", "Na^+/K^+-ATPase"],
  ["Cu2+(aq)", "Cu^2^+(aq)"], ["SO42-(aq)", "SO_4^2^-(aq)"], ["N-Boc", "N-Boc"], ["CH2-CH2", "CH_2-CH_2"], ["MeOH/H2O", "MeOH/H_2O"],
  ["m6A", "m^6A"], ["m6A-seq", "m^6A-seq"], ["m1A", "m^1A"], ["m5C", "m^5C"], ["m7G", "m^7G"], ["ac4C", "ac^4C"], ["m2,2G", "m^2,^2G"], ["ms2i6A", "ms^2i^6A"], ["m6Am", "m^6Am"],
  ["N6-methyladenosine", "N^6-methyladenosine"], ["N6,N6-dimethyladenosine", "N^6,N^6-dimethyladenosine"], ["O6-benzylguanine", "O^6-benzylguanine"],
  ["N2-purged", "N_2-purged"], ["O2-saturated", "O_2-saturated"], ["1H-indole", "1H-indole"], ["2H-pyran", "2H-pyran"], ["15N-labelled", "^1^5N-labelled"],
  ["O2•-", "O_2^•^-"], ["e-", "e^-"], ["2+", "^2^+"],
];
for (const [t, w] of single) eq(t, w, false);
// several words at once (a selected paragraph) and typing
const multi = [
  ["1H NMR (400 MHz, CDCl3) δ 7.26 (d, J = 8.0 Hz, 2H), 3.85 (s, 3H).", "^1H NMR (400 MHz, CDCl_3) δ 7.26 (d, J = 8.0 Hz, 2H), 3.85 (s, 3H)."],
  ["HRMS (ESI) m/z: [M+H]+ calcd for C20H26N3O4+ 372.1918; found 372.1920.", "HRMS (ESI) m/z: [M+H]^+ calcd for C_2_0H_2_6N_3O_4^+ 372.1918; found 372.1920."],
  ["See Figure S1 and Table S2; HEK293T and U2OS cells, YTHDC1 and YTHDF2, METTL3, ALKBH5.", "See Figure S1 and Table S2; HEK293T and U2OS cells, YTHDC1 and YTHDF2, METTL3, ALKBH5."],
  ["The m6A reader binds N6-methyladenosine in DEPC-H2O with 10 mM MgCl2 under N2.", "The m^6A reader binds N^6-methyladenosine in DEPC-H_2O with 10 mM MgCl_2 under N_2."],
  ["Pd- and Ni-catalysed couplings; N- and C-terminal tags; Cl- and Br- ions.", "Pd- and Ni-catalysed couplings; N- and C-terminal tags; Cl^- and Br^- ions."],
  ["向CuSO4溶液中加入NaOH，得到Cu(OH)2沉淀，Cu2SO42-，硫酸亚铜", "向CuSO_4溶液中加入NaOH，得到Cu(OH)_2沉淀，Cu_2SO_4^2^-，硫酸亚铜"],
  ["IC50 and OD600 were measured; PDB 6O7K; 1H-indole; C18 column; S8 and P4.", "IC_5_0 and OD_6_0_0 were measured; PDB 6O7K; 1H-indole; C18 column; S_8 and P4."],
  ["Et3N, Pd(PPh3)4, CH2Cl2, Boc2O and DMSO-d6 (CD3OD, D2O).", "Et_3N, Pd(PPh_3)_4, CH_2Cl_2, Boc_2O and DMSO-d_6 (CD_3OD, D_2O)."],
  ["SO42- and NO3- ions, Fe3+, Cu2+ and e-.", "SO_4^2^- and NO_3^- ions, Fe^3^+, Cu^2^+ and e^-."],
  ["CuSO4.5H2O and Li0.5CoO2 in 2H2O", "CuSO_4·5H_2O and Li_0_._5CoO_2 in 2H_2O"],
];
for (const [t, w] of multi) eq(t, w, true);
console.log(fails ? fails + " FAILED" : "all ok");
const more = [
  ["[13C6]glucose", "[^1^3C_6]glucose", false], ["[U-13C]glucose", "[U-^1^3C]glucose", false], ["γ-Fe2O3", "γ-Fe_2O_3", false],
  ["Pd2(dba)3", "Pd_2(dba)_3", false], ["[Ir(cod)Cl]2", "[Ir(cod)Cl]_2", false], ["PhB(OH)2", "PhB(OH)_2", false], ["B2pin2", "B_2pin_2", false],
  ["加入H2O2（30%），再用NaOH（2 M）调节", "加入H_2O_2（30%），再用NaOH（2 M）调节", true],
  ["称取CuSO4·5H2O（2.50 g）溶于H2O", "称取CuSO_4·5H_2O（2.50 g）溶于H_2O", true],
  ["（NH4）2SO4和Ca（OH）2", "（NH_4）_2SO_4和Ca（OH）_2", true],
  ["Pd(OAc)2, Ni(cod)2, Cp2ZrCl2, nBuLi, t-BuOK, Me3SiCl, nBu4NF, B2pin2, CF3COOH and α-Fe2O3", "Pd(OAc)_2, Ni(cod)_2, Cp_2ZrCl_2, nBuLi, t-BuOK, Me_3SiCl, nBu_4NF, B_2pin_2, CF_3COOH and α-Fe_2O_3", true],
  ["Cu-和Fe-催化的反应，Cl-和Br-离子", "Cu-和Fe-催化的反应，Cl^-和Br^-离子", true],
];
let f2 = 0;
for (const [t, w, st] of more) { const got = show(t, st); if (got !== w) { f2++; console.log("FAIL " + (st ? "[strict] " : "") + JSON.stringify(t) + " -> " + got + "   (want " + w + ")"); } }
console.log(f2 ? f2 + " more FAILED" : "more ok");
if (fails || f2) process.exitCode = 1;

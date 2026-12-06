"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { db } from "@/lib/firebase";
import { doc, setDoc, serverTimestamp } from "firebase/firestore";

export default function RegisterApplicationPage() {
  const router = useRouter();

  const [fullName, setFullName] = useState("");
  const [country, setCountry] = useState("Ethiopia");
  const [phone, setPhone] = useState("+251");

  // Referral state
  const [showReferral, setShowReferral] = useState(false);
  const [referrerName, setReferrerName] = useState("");
  const [referrerPhone, setReferrerPhone] = useState("");

  // Local receipt state (NOT saved to Firestore)
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleReceiptChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setReceiptFile(file);

    // Create a local preview URL if it's an image
    if (file.type.startsWith("image/")) {
      const objectUrl = URL.createObjectURL(file);
      setReceiptPreview(objectUrl);
    } else {
      setReceiptPreview(null);
    }
  };

  const removeReceipt = () => {
    setReceiptFile(null);
    if (receiptPreview) {
      URL.revokeObjectURL(receiptPreview);
      setReceiptPreview(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const cleanPhone = phone.replace(/\s+/g, "").trim();

    if (!cleanPhone.startsWith("+251") || cleanPhone.length < 13) {
      alert("Please enter a valid Ethiopian phone number starting with +251 (e.g., +2519xxxxxxxx)");
      return;
    }

    if (!fullName.trim()) {
      alert("Please enter your full name.");
      return;
    }

    // Optional: Remove this check if you don't want the receipt upload to be mandatory
    if (!receiptFile) {
      alert("Please upload your Telebirr payment receipt.");
      return;
    }

    setLoading(true);

    try {
      const lastFourDigits = cleanPhone.slice(-4);
      const docRef = doc(db, "pendingApplications", cleanPhone);

      // Receipt is intentionally excluded from Firestore
      await setDoc(
        docRef,
        {
          fullName: fullName.trim(),
          country,
          phone: cleanPhone,
          lastFourDigits: lastFourDigits,
          referredBy: showReferral
            ? {
                name: referrerName.trim(),
                phone: referrerPhone.trim(),
              }
            : null,
          isActive: false,
          status: "pending_payment",
          createdAt: serverTimestamp(),
        },
        { merge: true }
      );

      setSubmitted(true);
    } catch (error) {
      console.error("Error submitting application:", error);
      alert("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <div style={{ minHeight: "100vh", background: "#33a285", display: "flex", justifyContent: "center", alignItems: "center", padding: "20px" }}>
        <div style={{ background: "white", padding: "40px", borderRadius: "24px", maxWidth: "500px", textAlign: "center", boxShadow: "0 10px 35px rgba(0,0,0,0.1)" }}>
          <div style={{ fontSize: "50px", marginBottom: "20px" }}>🎉</div>
          <h1 style={{ fontSize: "24px", marginBottom: "15px", color: "#333" }}>Application Received!</h1>
          <p style={{ color: "#666", lineHeight: 1.6, marginBottom: "25px" }}>
            Thank you! Please make sure you have transferred the <strong>300 Birr</strong> registration fee to Telebirr number: <strong>0922086245</strong>.
            Once verified, you will receive a confirmation message, and you can click Get start and proceed using same this phone number: <strong>{phone}</strong>.
          </p>
          <button
            onClick={() => router.push("/")}
            style={{ background: "#D4AF37", color: "white", border: "none", padding: "12px 24px", borderRadius: "12px", fontWeight: "bold", cursor: "pointer", fontSize: "16px" }}
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: "#33a285", display: "flex", justifyContent: "center", alignItems: "center", padding: "20px" }}>
      <div style={{ background: "white", padding: "40px", borderRadius: "28px", width: "100%", maxWidth: "500px", boxShadow: "0 10px 35px rgba(0,0,0,0.1)" }}>
        <h1 style={{ fontSize: "28px", fontWeight: "bold", marginBottom: "10px", color: "#222" }}>Join as a Creator</h1>
        <p style={{ color: "#666", fontSize: "15px", marginBottom: "25px", lineHeight: 1.5 }}>
          Fill out your details below and complete your payment via Telebirr to set up your store.
        </p>

        {/* Telebirr Payment Instruction Box */}
        <div style={{ background: "#fdf8e2", border: "1px solid #f3e5ab", borderRadius: "14px", padding: "16px", marginBottom: "25px", fontSize: "14px", color: "#444", lineHeight: 1.6 }}>
          💳 <strong>Telebirr Payment Instruction:</strong><br />
          Send the registration fee of{" "}
          <span style={{ textDecoration: "line-through", color: "#888", marginRight: "6px" }}>
            100 Birr
          </span>
          <strong style={{ color: "#D4AF37", fontSize: "16px" }}>300 Birr</strong> to Telebirr account:{" "}
          <strong style={{ color: "#D4AF37", fontSize: "16px" }}>0922086245</strong> before submitting this form.
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div>
            <label style={{ display: "block", fontWeight: "bold", marginBottom: "8px", fontSize: "14px" }}>Full Name</label>
            <input
              type="text"
              placeholder="e.g. Dagmawit Fekadu"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              style={{ width: "100%", padding: "14px", borderRadius: "12px", border: "1px solid #ddd", fontSize: "15px", boxSizing: "border-box" }}
            />
          </div>

          <div>
            <label style={{ display: "block", fontWeight: "bold", marginBottom: "8px", fontSize: "14px" }}>Country</label>
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              style={{ width: "100%", padding: "14px", borderRadius: "12px", border: "1px solid #ddd", fontSize: "15px", background: "white", boxSizing: "border-box" }}
            >
              <option value="Ethiopia">Ethiopia</option>
            </select>
          </div>

          <div>
            <label style={{ display: "block", fontWeight: "bold", marginBottom: "8px", fontSize: "14px" }}>Phone Number (Telebirr)</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+2519xxxxxxxx"
              required
              style={{ width: "100%", padding: "14px", borderRadius: "12px", border: "1px solid #ddd", fontSize: "15px", boxSizing: "border-box" }}
            />
            <span style={{ fontSize: "12px", color: "#888", marginTop: "4px", display: "block" }}>Must start with +251</span>
          </div>

          {/* Referral Toggle Section */}
          <div style={{ borderTop: "1px solid #eee", paddingTop: "15px" }}>
            {!showReferral ? (
              <button
                type="button"
                onClick={() => setShowReferral(true)}
                style={{ background: "none", border: "none", color: "#2563eb", fontWeight: "bold", cursor: "pointer", padding: "0", fontSize: "14px" }}
              >
                + Who referred you? (Optional)
              </button>
            ) : (
              <div style={{ background: "#f9fafb", padding: "16px", borderRadius: "12px", border: "1px solid #e5e7eb", display: "flex", flexDirection: "column", gap: "15px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontWeight: "bold", fontSize: "14px", color: "#333" }}>Referrer Details</span>
                  <button
                    type="button"
                    onClick={() => { setShowReferral(false); setReferrerName(""); setReferrerPhone(""); }}
                    style={{ background: "none", border: "none", color: "#ef4444", fontSize: "12px", cursor: "pointer", fontWeight: "bold" }}
                  >
                    Remove
                  </button>
                </div>

                <div>
                  <label style={{ display: "block", fontWeight: "500", marginBottom: "6px", fontSize: "13px" }}>Referrer's Full Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Henok Sileshi"
                    value={referrerName}
                    onChange={(e) => setReferrerName(e.target.value)}
                    style={{ width: "100%", padding: "12px", borderRadius: "10px", border: "1px solid #ddd", fontSize: "14px", boxSizing: "border-box" }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontWeight: "500", marginBottom: "6px", fontSize: "13px" }}>Referrer's Phone Number</label>
                  <input
                    type="text"
                    placeholder="+2519xxxxxxxx"
                    value={referrerPhone}
                    onChange={(e) => setReferrerPhone(e.target.value)}
                    style={{ width: "100%", padding: "12px", borderRadius: "10px", border: "1px solid #ddd", fontSize: "14px", boxSizing: "border-box" }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Upload Receipt Section (Client-side only, not saved to Firestore) */}
          <div style={{ borderTop: "1px solid #eee", paddingTop: "15px" }}>
            <label style={{ display: "block", fontWeight: "bold", marginBottom: "8px", fontSize: "14px" }}>
              Upload Payment Receipt
            </label>

            {!receiptFile ? (
              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "20px",
                  border: "2px dashed #d1d5db",
                  borderRadius: "12px",
                  background: "#f9fafb",
                  cursor: "pointer",
                  textAlign: "center",
                }}
              >
                <span style={{ fontSize: "24px", marginBottom: "6px" }}>🧾</span>
                <span style={{ fontSize: "14px", fontWeight: "600", color: "#374151" }}>
                  Click to upload Telebirr receipt
                </span>
                <span style={{ fontSize: "12px", color: "#6b7280", marginTop: "4px" }}>
                  PNG, JPG, or PDF
                </span>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={handleReceiptChange}
                  style={{ display: "none" }}
                />
              </label>
            ) : (
              <div
                style={{
                  border: "1px solid #e5e7eb",
                  borderRadius: "12px",
                  padding: "12px",
                  background: "#f9fafb",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: "13px", fontWeight: "600", color: "#333", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "80%" }}>
                    📎 {receiptFile.name}
                  </span>
                  <button
                    type="button"
                    onClick={removeReceipt}
                    style={{ background: "none", border: "none", color: "#ef4444", fontSize: "12px", fontWeight: "bold", cursor: "pointer" }}
                  >
                    Remove
                  </button>
                </div>

                {receiptPreview && (
                  <img
                    src={receiptPreview}
                    alt="Receipt preview"
                    style={{ width: "100%", maxHeight: "180px", objectFit: "contain", borderRadius: "8px", border: "1px solid #e5e7eb", background: "white" }}
                  />
                )}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{
              marginTop: "10px",
              width: "100%",
              padding: "16px",
              background: loading ? "#999" : "#D4AF37",
              color: "white",
              border: "none",
              borderRadius: "14px",
              fontWeight: "bold",
              fontSize: "18px",
              cursor: loading ? "not-allowed" : "pointer",
            }}
          >
            {loading ? "Submitting..." : "Submit Application"}
          </button>
        </form>
      </div>
    </div>
  );
}
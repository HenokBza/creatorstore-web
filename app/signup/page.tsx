"use client";

import { useState, useEffect, useCallback } from "react";
import { createUserWithEmailAndPassword } from "firebase/auth";
import { auth, db, storage } from "@/lib/firebase";
import { useRouter } from "next/navigation";

import {
  doc,
  setDoc,
  collection,
  query,
  where,
  getDocs,
} from "firebase/firestore";

import {
  ref,
  uploadBytes,
  getDownloadURL,
  uploadString,
} from "firebase/storage";

const ETHIOPIA_REGISTRATION_FEE_ETB = "50";

interface EtSignupDraft {
  profession: string;
  prefix: string;
  rawName: string;
  fullName: string;
  email: string;
  storeName: string;
  storeURL: string;
  country: string;
  phone: string;
  amountEtb: string;
  profileImageDataUrl?: string;
  profileImageName?: string;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read profile image."));
    reader.readAsDataURL(file);
  });
}

export default function SignupPage() {
  const router = useRouter();
  const [country, setCountry] = useState("");
  const [phone, setPhone] = useState("");

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState("/profile-placeholder.png");
  const [savedImageDataUrl, setSavedImageDataUrl] = useState<string>("");
  const [savedImageName, setSavedImageName] = useState<string>("");

  const [profession, setProfession] = useState("");
  const [prefix, setPrefix] = useState("Mr");

  const [name, setName] = useState("");
  const [storeName, setStoreName] = useState("");
  const [storeNameStatus, setStoreNameStatus] = useState<
    "checking" | "available" | "taken" | ""
  >("");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);

  const isEthiopiaCreator =
    country.trim().toLowerCase() === "ethiopia" ||
    country.trim().toUpperCase() === "ET" ||
    phone.trim().startsWith("+251");

  const handleImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFile(file);
    setSavedImageName(file.name);
    const imageURL = URL.createObjectURL(file);
    setImagePreview(imageURL);

    fileToDataUrl(file)
      .then((dataUrl) => setSavedImageDataUrl(dataUrl))
      .catch(() => {});
  };

  const validatePassword = (pwd: string) => {
    const hasUpperCase = /[A-Z]/.test(pwd);
    const hasLowerCase = /[a-z]/.test(pwd);
    const hasNumber = /[0-9]/.test(pwd);
    const hasSpecial = /[!@#$%^&*(),.?":{}|<>]/.test(pwd);
    const hasLength = pwd.length >= 8;

    return (
      hasLength &&
      hasUpperCase &&
      hasLowerCase &&
      hasNumber &&
      hasSpecial
    );
  };

  const checkStoreName = useCallback(async (value: string) => {
    const normalizedName = value
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "");

    if (!normalizedName) {
      setStoreNameStatus("");
      return;
    }

    setStoreNameStatus("checking");

    try {
      const q = query(
        collection(db, "users"),
        where("storeName", "==", normalizedName)
      );

      const snapshot = await getDocs(q);

      if (!snapshot.empty) {
        setStoreNameStatus("taken");
      } else {
        setStoreNameStatus("available");
      }
    } catch (err) {
      console.error("Store name check error:", err);
      setStoreNameStatus("");
    }
  }, []);

  const uploadProfileImageIfPresent = useCallback(
    async (userId: string): Promise<string> => {
      if (selectedFile) {
        const imageRef = ref(storage, `profileImages/${userId}/avatar`);
        await uploadBytes(imageRef, selectedFile);
        return await getDownloadURL(imageRef);
      }

      if (
        savedImageDataUrl &&
        savedImageDataUrl.startsWith("data:image/")
      ) {
        const imageRef = ref(storage, `profileImages/${userId}/avatar`);
        await uploadString(imageRef, savedImageDataUrl, "data_url");
        return await getDownloadURL(imageRef);
      }

      return "";
    },
    [savedImageDataUrl, selectedFile]
  );

  const finalizeAccountCreation = useCallback(
    async (params: {
      emailVal: string;
      passwordVal: string;
      professionVal: string;
      fullNameVal: string;
      storeNameVal: string;
      countryVal: string;
      phoneVal: string;
      orderId?: string | null;
      paidEtb?: boolean;
    }) => {
      const userCredential = await createUserWithEmailAndPassword(
        auth,
        params.emailVal,
        params.passwordVal
      );

      const user = userCredential.user;
      const profileImageURL = await uploadProfileImageIfPresent(user.uid);

      const normalizedStore = params.storeNameVal
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "");

      await setDoc(doc(db, "users", user.uid), {
        profession: params.professionVal.trim(),
        name: params.fullNameVal.trim(),
        email: params.emailVal.trim().toLowerCase(),
        storeName: normalizedStore,
        storeURL: `creatorstore.ca/${normalizedStore}`,
        profileImage: profileImageURL,
        country: params.countryVal,
        visits: 0,
        phone: params.phoneVal.trim(),
        ...(params.paidEtb
          ? {
              registrationPaid: true,
              registrationFeeAmount: Number(ETHIOPIA_REGISTRATION_FEE_ETB),
              registrationCurrency: "ETB",
              registrationOrderId: params.orderId || null,
            }
          : {}),
        createdAt: new Date(),
      });

      sessionStorage.removeItem("creatorstore_et_signup_draft");
      sessionStorage.removeItem("creatorstore_telebirr_order_id");

      alert("Account created successfully 🚀");
      router.push("/login");
    },
    [router, uploadProfileImageIfPresent]
  );

  const verifyOrderStatus = useCallback(
    async (orderId: string) => {
      setCheckingPayment(true);
      setError("");

      try {
        const res = await fetch(
          `/api/telebirr/order-status?merchOrderId=${encodeURIComponent(
            orderId
          )}`,
          { cache: "no-store" }
        );
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data?.error || "Could not verify payment status.");
        }

        if (data.paid) {
          setPaymentConfirmed(true);
          setStatusMessage(
            "Payment confirmed! Your details and profile picture are saved—enter your password and click Create Account."
          );
        } else if (data.status === "failed") {
          setPaymentConfirmed(false);
          setError(
            `Payment was not completed (${data.tradeStatus || "failed"}). Click Continue to try payment again.`
          );
        } else {
          setPaymentConfirmed(false);
          setStatusMessage(
            `Payment status is still pending (${orderId}). Once paid, click "Check Payment Status" or click Create Account.`
          );
        }
      } catch (err: any) {
        setError(err?.message || "Error checking payment status.");
      } finally {
        setCheckingPayment(false);
      }
    },
    []
  );

  useEffect(() => {
    const savedCountry = localStorage.getItem("signupCountry") || "";
    const savedPhone = localStorage.getItem("signupPhone") || "";
    const savedOrderId = sessionStorage.getItem("creatorstore_telebirr_order_id");
    const rawDraft = sessionStorage.getItem("creatorstore_et_signup_draft");

    let parsedDraft: EtSignupDraft | null = null;
    if (rawDraft) {
      try {
        parsedDraft = JSON.parse(rawDraft) as EtSignupDraft;
        if (parsedDraft.profession) setProfession(parsedDraft.profession);
        if (parsedDraft.prefix) setPrefix(parsedDraft.prefix);
        if (parsedDraft.rawName) setName(parsedDraft.rawName);
        if (parsedDraft.email) setEmail(parsedDraft.email);
        if (parsedDraft.storeName) {
          setStoreName(parsedDraft.storeName);
          checkStoreName(parsedDraft.storeName);
        }
        if (parsedDraft.country) setCountry(parsedDraft.country);
        if (parsedDraft.phone) setPhone(parsedDraft.phone);
        if (parsedDraft.profileImageDataUrl) {
          setSavedImageDataUrl(parsedDraft.profileImageDataUrl);
          setImagePreview(parsedDraft.profileImageDataUrl);
        }
        if (parsedDraft.profileImageName) {
          setSavedImageName(parsedDraft.profileImageName);
        }
        // Keep password empty on return so user enters it cleanly
        setPassword("");
      } catch {
        // Ignore malformed draft
      }
    }

    setCountry(savedCountry || parsedDraft?.country || "");
    setPhone(savedPhone || parsedDraft?.phone || "");

    if (savedOrderId) {
      setPendingOrderId(savedOrderId);
      verifyOrderStatus(savedOrderId);
    }
  }, [checkStoreName, verifyOrderStatus]);

  const handleSignup = async () => {
    setError("");
    setStatusMessage("");

    if (
      !profession ||
      !prefix ||
      !name ||
      !storeName ||
      !email ||
      !password
    ) {
      setError("Please fill all required fields");
      return;
    }

    if (storeNameStatus === "checking") {
      setError("Please wait while we check your StoreName.");
      return;
    }

    if (storeNameStatus === "taken") {
      setError(
        "This StoreName is already taken. Please choose another one."
      );
      return;
    }

    if (!validatePassword(password)) {
      setError(
        "Password must contain:\n• 8+ characters\n• Uppercase letter\n• Lowercase letter\n• Number\n• Special symbol"
      );
      return;
    }

    setSubmitting(true);

    try {
      const normalizedStoreName = storeName
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "");
      const fullDisplayName = `${prefix} ${name.trim()}`;

      // AFTER PAYMENT FOR ETHIOPIA: Create account once payment is confirmed
      if (isEthiopiaCreator && paymentConfirmed && pendingOrderId) {
        await finalizeAccountCreation({
          emailVal: email.trim().toLowerCase(),
          passwordVal: password,
          professionVal: profession.trim(),
          fullNameVal: fullDisplayName,
          storeNameVal: normalizedStoreName,
          countryVal: country || "Ethiopia",
          phoneVal: phone.trim(),
          orderId: pendingOrderId,
          paidEtb: true,
        });
        return;
      }

      // BEFORE PAYMENT FOR ETHIOPIA: Save draft + profile pic and start Telebirr order
      if (isEthiopiaCreator) {
        let imageDataUrlToSave = savedImageDataUrl;
        let imageNameToSave = savedImageName;

        if (selectedFile) {
          imageNameToSave = selectedFile.name;
          try {
            imageDataUrlToSave = await fileToDataUrl(selectedFile);
          } catch {
            imageDataUrlToSave = "";
          }
        }

        const draftPayload: EtSignupDraft = {
          profession: profession.trim(),
          prefix,
          rawName: name.trim(),
          fullName: fullDisplayName,
          email: email.trim().toLowerCase(),
          storeName: normalizedStoreName,
          storeURL: `creatorstore.ca/${normalizedStoreName}`,
          country: country || "Ethiopia",
          phone: phone.trim(),
          amountEtb: ETHIOPIA_REGISTRATION_FEE_ETB,
          profileImageDataUrl:
            imageDataUrlToSave && imageDataUrlToSave.length < 1_500_000
              ? imageDataUrlToSave
              : undefined,
          profileImageName: imageNameToSave || undefined,
        };

        sessionStorage.setItem(
          "creatorstore_et_signup_draft",
          JSON.stringify(draftPayload)
        );

        const res = await fetch("/api/telebirr/create-registration-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName: fullDisplayName,
            email: email.trim().toLowerCase(),
            phone: phone.trim(),
            storeName: normalizedStoreName,
            amountEtb: ETHIOPIA_REGISTRATION_FEE_ETB,
          }),
        });

        const data = await res.json();

        if (!res.ok || !data?.checkoutUrl) {
          throw new Error(
            data?.error || "Failed to initiate Telebirr payment."
          );
        }

        if (data.merchOrderId) {
          sessionStorage.setItem(
            "creatorstore_telebirr_order_id",
            String(data.merchOrderId)
          );
        }

        window.location.href = String(data.checkoutUrl);
        return;
      }

      // NON-ETHIOPIA PATH: Existing direct Firebase Auth + Firestore signup
      await finalizeAccountCreation({
        emailVal: email.trim().toLowerCase(),
        passwordVal: password,
        professionVal: profession.trim(),
        fullNameVal: fullDisplayName,
        storeNameVal: normalizedStoreName,
        countryVal: country,
        phoneVal: phone.trim(),
        paidEtb: false,
      });
    } catch (err: any) {
      setError(err?.message || "Something went wrong during signup.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        background: "#D4AF37",
        padding: "20px",
      }}
    >
      <div
        style={{
          width: "420px",
          background: "white",
          padding: "35px",
          borderRadius: "20px",
          boxShadow: "0 5px 20px rgba(0,0,0,.1)",
        }}
      >
        <h1
          style={{
            textAlign: "center",
            color: "#111",
            fontSize: "22px",
            marginBottom: "5px",
          }}
        >
          Creating CreatorStore Account
        </h1>
        <p
          style={{
            textAlign: "center",
            color: "#D4AF37",
            fontWeight: "bold",
            marginBottom: "20px",
            fontSize: "15px",
          }}
        >
          Upload profile pic
        </p>

        <div style={{ textAlign: "center", marginTop: "10px" }}>
          <img
            src={imagePreview}
            alt="profile"
            style={{
              width: "100px",
              height: "100px",
              borderRadius: "50%",
              objectFit: "cover",
              border: "4px solid #D4AF37",
            }}
          />

          <div style={{ marginTop: "15px" }}>
            <input
              id="profile-upload"
              type="file"
              accept="image/*"
              onChange={handleImage}
              style={{ display: "none" }}
            />
            <label
              htmlFor="profile-upload"
              className="interactive-btn"
              style={{
                background: "#D4AF37",
                color: "white",
                padding: "10px 20px",
                borderRadius: "8px",
                fontWeight: "bold",
                cursor: "pointer",
                display: "inline-block",
                fontSize: "14px",
                boxShadow: "0 2px 5px rgba(0,0,0,0.1)",
              }}
            >
              {selectedFile || savedImageName
                ? "Change Profile"
                : "Upload Profile "}
            </label>
            {(selectedFile || savedImageName) && (
              <p
                style={{
                  fontSize: "12px",
                  color: "#666",
                  marginTop: "5px",
                }}
              >
                {selectedFile ? selectedFile.name : savedImageName}
              </p>
            )}
          </div>
        </div>

        {statusMessage && (
          <div
            style={{
              background: "#ECFDF5",
              color: "#065F46",
              border: "1px solid #A7F3D0",
              padding: "12px",
              borderRadius: "10px",
              marginTop: "15px",
              fontSize: "13px",
              lineHeight: "19px",
            }}
          >
            {statusMessage}
          </div>
        )}

        {pendingOrderId && !paymentConfirmed && (
          <button
            type="button"
            onClick={() => verifyOrderStatus(pendingOrderId)}
            disabled={checkingPayment}
            style={{
              marginTop: "10px",
              width: "100%",
              padding: "10px 14px",
              borderRadius: "8px",
              border: "1px solid #D4AF37",
              background: "#FFFBEB",
              color: "#92400E",
              fontWeight: "bold",
              cursor: checkingPayment ? "not-allowed" : "pointer",
              fontSize: "13px",
            }}
          >
            {checkingPayment
              ? "Checking Payment Status..."
              : "Check Payment Status"}
          </button>
        )}

        {error && (
          <p
            style={{
              color: "red",
              marginTop: "15px",
              fontSize: "14px",
              whiteSpace: "pre-line",
            }}
          >
            {error}
          </p>
        )}

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "15px",
            marginTop: "20px",
          }}
        >
          <input
            placeholder="Profession/Occupation"
            value={profession}
            onChange={(e) => setProfession(e.target.value)}
            style={{
              padding: "14px",
              borderRadius: "10px",
              border: "1px solid #ddd",
              outline: "none",
            }}
          />

          <div style={{ display: "flex", gap: "10px" }}>
            <select
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              style={{
                padding: "14px",
                borderRadius: "10px",
                border: "1px solid #ddd",
                background: "white",
                outline: "none",
                cursor: "pointer",
              }}
            >
              <option value="Mr">Mr.</option>
              <option value="Ms">Ms.</option>
              <option value="Miss">Miss</option>
              <option value="Mrs">Mrs.</option>
              <option value="Dr">Dr.</option>
              <option value="Prof">Prof.</option>
              <option value="Teacher">Teacher</option>
            </select>

            <input
              placeholder="First Name and Last Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{
                flex: 1,
                padding: "14px",
                borderRadius: "10px",
                border: "1px solid #ddd",
                outline: "none",
              }}
            />
          </div>

          <div>
            <input
              placeholder="StoreName"
              value={storeName}
              onChange={(e) => {
                const value = e.target.value
                  .toLowerCase()
                  .replace(/\s+/g, "");

                setStoreName(value);
                checkStoreName(value);
              }}
              style={{
                width: "100%",
                padding: "14px",
                borderRadius: "10px",
                border: "1px solid #ddd",
                outline: "none",
                boxSizing: "border-box",
              }}
            />

            {storeName && (
              <div
                style={{
                  fontSize: "12px",
                  marginTop: "5px",
                  paddingLeft: "4px",
                }}
              >
                Your store link:{" "}
                <strong style={{ color: "#33a285" }}>
                  creatorstore.ca/{storeName}
                </strong>
              </div>
            )}

            {storeNameStatus === "checking" && (
              <div
                style={{
                  fontSize: "13px",
                  color: "#777",
                  marginTop: "5px",
                }}
              >
                Checking StoreName...
              </div>
            )}

            {storeNameStatus === "available" && (
              <div
                style={{
                  fontSize: "13px",
                  color: "green",
                  marginTop: "5px",
                  fontWeight: "bold",
                }}
              >
                ✓ StoreName is available
              </div>
            )}

            {storeNameStatus === "taken" && (
              <div
                style={{
                  fontSize: "13px",
                  color: "red",
                  marginTop: "5px",
                  fontWeight: "bold",
                }}
              >
                ✕ This StoreName is already taken. Please choose another one.
              </div>
            )}
          </div>

          <input
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{
              padding: "14px",
              borderRadius: "10px",
              border: "1px solid #ddd",
              outline: "none",
            }}
          />

          <div style={{ position: "relative" }}>
            <input
              type={showPassword ? "text" : "password"}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{
                padding: "14px",
                width: "100%",
                boxSizing: "border-box",
                paddingRight: "50px",
                borderRadius: "10px",
                border: "1px solid #ddd",
                outline: "none",
              }}
            />

            <span
              onClick={() => setShowPassword(!showPassword)}
              style={{
                position: "absolute",
                right: "15px",
                top: "50%",
                transform: "translateY(-50%)",
                cursor: "pointer",
                fontSize: "20px",
                userSelect: "none",
              }}
            >
              {showPassword ? "👁️" : "🙈"}
            </span>
          </div>

          <p
            style={{
              fontSize: "13px",
              color: "#666",
              marginTop: "-5px",
              lineHeight: "20px",
            }}
          >
            🔒 Password must contain:
            <br />
            • Minimum 8 characters
            <br />
            • One uppercase letter (A-Z)
            <br />
            • One lowercase letter (a-z)
            <br />
            • One number (0-9)
            <br />
            • One special symbol (!@#$...)
          </p>

          {isEthiopiaCreator && (
            <div
              style={{
                background: "#FFFBEB",
                border: "1px solid #FDE68A",
                color: "#92400E",
                padding: "12px",
                borderRadius: "10px",
                fontSize: "13px",
                lineHeight: "19px",
              }}
            >
              🇪🇹 Ethiopian Creator one time Registration Fee will apply:
            </div>
          )}

          <button
            onClick={handleSignup}
            disabled={submitting}
            className="interactive-btn"
            style={{
              background: submitting ? "#999" : "#D4AF37",
              color: "white",
              padding: "15px",
              border: "none",
              borderRadius: "10px",
              fontWeight: "bold",
              cursor: submitting ? "not-allowed" : "pointer",
              fontSize: "16px",
            }}
          >
            {submitting
              ? "Processing..."
              : isEthiopiaCreator
              ? paymentConfirmed
                ? "Create Account"
                : "Continue"
              : "Create Account"}
          </button>

          <div
            style={{
              marginTop: "15px",
              textAlign: "center",
              fontSize: "13px",
              color: "#666",
              lineHeight: "20px",
            }}
          >
            By Create Account, you agree to our{" "}
            <a
              href="/terms"
              style={{
                color: "#D4AF37",
                fontWeight: "bold",
                textDecoration: "none",
              }}
            >
              Terms of Service
            </a>{" "}
            and{" "}
            <a
              href="/privacy"
              style={{
                color: "#D4AF37",
                fontWeight: "bold",
                textDecoration: "none",
              }}
            >
              Privacy Policy
            </a>
            .
          </div>

          <div
            style={{
              marginTop: "10px",
              textAlign: "center",
              fontSize: "15px",
            }}
          >
            Already have an account?{" "}
            <a
              href="/login"
              className="interactive-btn"
              style={{
                color: "#D4AF37",
                fontWeight: "bold",
                textDecoration: "none",
              }}
            >
              Login
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
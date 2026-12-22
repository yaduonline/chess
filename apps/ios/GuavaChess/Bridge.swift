// What a web view can't do for the game, done natively and answered with a
// promise (web/native.js is the other side, DECISIONS D77): passkeys for
// guavachess.com, the clipboard and the share sheet. Each reply is
// ["ok": value] or ["error": name, "message": text], where the name is the
// one a browser would use, so the game handles both the same way.

import AuthenticationServices
import UIKit
import WebKit

final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    static let names = ["passkey", "copy", "share"]
    weak var webView: WKWebView?
    private var passkeys: PasskeyRequest?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        // Only the bundled game may ask.
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == BundleSchemeHandler.scheme else {
            return replyHandler(Bridge.failure("SecurityError"), nil)
        }
        let reply: ([String: Any]) -> Void = { replyHandler($0, nil) }
        switch message.name {
        case "copy":
            guard let text = message.body as? String else { return reply(Bridge.failure("TypeError")) }
            UIPasteboard.general.string = text
            reply(["ok": true])
        case "share": share(message.body as? [String: Any] ?? [:], reply)
        case "passkey": passkey(message.body as? [String: Any] ?? [:], reply)
        default: reply(Bridge.failure("NotSupportedError"))
        }
    }

    static func failure(_ name: String, _ message: String = "") -> [String: Any] { ["error": name, "message": message] }

    // MARK: Share sheet

    private func share(_ body: [String: Any], _ reply: @escaping ([String: Any]) -> Void) {
        var items: [Any] = []
        for file in body["files"] as? [[String: Any]] ?? [] {
            guard let name = file["name"] as? String, let text = file["data"] as? String, let data = Data(base64Encoded: text) else { continue }
            // Its own folder each time, so the name the person sees is ours.
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            let url = folder.appendingPathComponent((name as NSString).lastPathComponent)
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                try data.write(to: url)
                items.append(url)
            } catch { continue }
        }
        if let text = body["text"] as? String, !text.isEmpty { items.append(text) }
        if let link = body["url"] as? String, let url = URL(string: link) { items.append(url) }
        guard !items.isEmpty, let view = webView, let top = view.window?.rootViewController else { return reply(Bridge.failure("TypeError")) }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, done, _, _ in reply(done ? ["ok": true] : Bridge.failure("AbortError")) }
        // iPad shows it as a popover and needs somewhere to point.
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        sheet.popoverPresentationController?.permittedArrowDirections = []
        (top.presentedViewController ?? top).present(sheet, animated: true)
    }

    // MARK: Passkeys

    private func passkey(_ body: [String: Any], _ reply: @escaping ([String: Any]) -> Void) {
        guard passkeys == nil else { return reply(Bridge.failure("NotAllowedError", "a passkey request is already open")) }
        guard let window = webView?.window, let rpId = body["rpId"] as? String,
              let challenge = Data(base64URL: body["challenge"] as? String) else { return reply(Bridge.failure("TypeError")) }
        let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(relyingPartyIdentifier: rpId)
        let request: ASAuthorizationRequest
        if body["op"] as? String == "create" {
            guard let name = body["name"] as? String, let user = Data(base64URL: body["userId"] as? String) else { return reply(Bridge.failure("TypeError")) }
            let create = provider.createCredentialRegistrationRequest(challenge: challenge, name: name, userID: user)
            if #available(iOS 17.4, *) {
                create.excludedCredentials = (body["exclude"] as? [String] ?? []).compactMap { Data(base64URL: $0) }
                    .map { ASAuthorizationPlatformPublicKeyCredentialDescriptor(credentialID: $0) }
            }
            request = create
        } else {
            request = provider.createCredentialAssertionRequest(challenge: challenge)
        }
        let running = PasskeyRequest(window: window) { [weak self] result in
            self?.passkeys = nil
            reply(result)
        }
        passkeys = running
        running.start(request)
    }
}

/// One passkey sheet, from request to answer.
private final class PasskeyRequest: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private let window: UIWindow
    private let done: ([String: Any]) -> Void

    init(window: UIWindow, done: @escaping ([String: Any]) -> Void) {
        self.window = window
        self.done = done
    }

    func start(_ request: ASAuthorizationRequest) {
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        controller.performRequests()
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { window }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        switch authorization.credential {
        case let made as ASAuthorizationPlatformPublicKeyCredentialRegistration:
            guard let attestation = made.rawAttestationObject else { return done(Bridge.failure("UnknownError", "no attestation")) }
            done(["ok": ["id": made.credentialID.base64URL, "clientDataJSON": made.rawClientDataJSON.base64URL, "attestationObject": attestation.base64URL]])
        case let used as ASAuthorizationPlatformPublicKeyCredentialAssertion:
            done(["ok": ["id": used.credentialID.base64URL, "clientDataJSON": used.rawClientDataJSON.base64URL,
                         "authenticatorData": used.rawAuthenticatorData.base64URL, "signature": used.signature.base64URL]])
        default:
            done(Bridge.failure("UnknownError"))
        }
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let code = (error as? ASAuthorizationError)?.code
        if #available(iOS 18.0, *), code == .matchedExcludedCredential { return done(Bridge.failure("InvalidStateError")) }
        done(Bridge.failure(code == .canceled ? "NotAllowedError" : "UnknownError", error.localizedDescription))
    }
}

private extension Data {
    init?(base64URL text: String?) {
        guard var s = text?.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/") else { return nil }
        while s.count % 4 != 0 { s += "=" }
        self.init(base64Encoded: s)
    }

    var base64URL: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}

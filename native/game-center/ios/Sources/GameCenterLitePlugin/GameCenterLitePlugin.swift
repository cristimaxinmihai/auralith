import Foundation
import Capacitor
import GameKit
import StoreKit

/// Tiny Game Center bridge used by progress.js:
///   signIn()                         -> { authenticated }
///   submitScore({ leaderboardId, score }) -> { ok }
///   showLeaderboard({ leaderboardId })
///   getRank({ leaderboardId })       -> { ok, rank, score, total, above: { name, score } }
@objc(GameCenterLitePlugin)
public class GameCenterLitePlugin: CAPPlugin, CAPBridgedPlugin, GKGameCenterControllerDelegate {
    public let identifier = "GameCenterLitePlugin"
    public let jsName = "GameCenterLite"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "submitScore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showLeaderboard", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getRank", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise)
    ]

    private var pendingSignIn: [CAPPluginCall] = []
    private var handlerInstalled = false

    @objc func signIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let local = GKLocalPlayer.local
            if local.isAuthenticated {
                call.resolve(["authenticated": true])
                return
            }
            self.pendingSignIn.append(call)
            if self.handlerInstalled { return }
            self.handlerInstalled = true
            local.authenticateHandler = { [weak self] viewController, _ in
                guard let self = self else { return }
                if let vc = viewController {
                    self.bridge?.viewController?.present(vc, animated: true, completion: nil)
                    return
                }
                let ok = GKLocalPlayer.local.isAuthenticated
                let calls = self.pendingSignIn
                self.pendingSignIn.removeAll()
                for c in calls { c.resolve(["authenticated": ok]) }
            }
        }
    }

    @objc func submitScore(_ call: CAPPluginCall) {
        guard let id = call.getString("leaderboardId"), let score = call.getInt("score") else {
            call.reject("leaderboardId and score are required")
            return
        }
        guard GKLocalPlayer.local.isAuthenticated else {
            call.resolve(["ok": false])
            return
        }
        GKLeaderboard.submitScore(score, context: 0, player: GKLocalPlayer.local, leaderboardIDs: [id]) { error in
            call.resolve(["ok": error == nil])
        }
    }

    @objc func showLeaderboard(_ call: CAPPluginCall) {
        let id = call.getString("leaderboardId") ?? ""
        DispatchQueue.main.async {
            let vc = GKGameCenterViewController(leaderboardID: id, playerScope: .global, timeScope: .allTime)
            vc.gameCenterDelegate = self
            self.bridge?.viewController?.present(vc, animated: true, completion: nil)
            call.resolve()
        }
    }

    /// Apple's standard "Enjoying the game?" rating pop-up. iOS decides if it is shown (max 3 times a year).
    @objc func requestReview(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let scenes = UIApplication.shared.connectedScenes
            if let scene = scenes.first(where: { $0.activationState == .foregroundActive }) as? UIWindowScene {
                SKStoreReviewController.requestReview(in: scene)
            }
            call.resolve()
        }
    }

    public func gameCenterViewControllerDidFinish(_ gameCenterViewController: GKGameCenterViewController) {
        gameCenterViewController.dismiss(animated: true, completion: nil)
    }

    @objc func getRank(_ call: CAPPluginCall) {
        guard let id = call.getString("leaderboardId"), GKLocalPlayer.local.isAuthenticated else {
            call.resolve(["ok": false])
            return
        }
        GKLeaderboard.loadLeaderboards(IDs: [id]) { boards, _ in
            guard let board = boards?.first else {
                call.resolve(["ok": false])
                return
            }
            board.loadEntries(for: [GKLocalPlayer.local], timeScope: .allTime) { mine, _, _ in
                guard let me = mine, me.rank > 0 else {
                    call.resolve(["ok": false])
                    return
                }
                var result: [String: Any] = ["ok": true, "rank": me.rank, "score": me.score]
                let start = max(1, me.rank - 1)
                board.loadEntries(for: .global, timeScope: .allTime, range: NSRange(location: start, length: 1)) { _, entries, total, _ in
                    result["total"] = total
                    if me.rank > 1, let above = entries?.first {
                        result["above"] = ["name": above.player.displayName, "score": above.score]
                    }
                    call.resolve(result)
                }
            }
        }
    }
}

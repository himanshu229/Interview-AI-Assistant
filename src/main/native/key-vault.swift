import CryptoKit
import Foundation
import Security

private struct Envelope: Codable {
    let wrappedPrivateKey: Data
    let ephemeralPublicKey: Data
    let ciphertext: Data
}

private enum VaultError: Error {
    case accessControl, invalidInput
}

private func encryptionKey(_ secret: SharedSecret) -> SymmetricKey {
    secret.hkdfDerivedSymmetricKey(
        using: SHA256.self, salt: Data(),
        sharedInfo: Data("AI Interview Assistant OpenAI key vault v1".utf8),
        outputByteCount: 32
    )
}

private func seal(_ plaintext: Data) throws -> Data {
    guard let access = SecAccessControlCreateWithFlags(
        nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, .privateKeyUsage, nil
    ) else { throw VaultError.accessControl }
    let recipient = try SecureEnclave.P256.KeyAgreement.PrivateKey(accessControl: access)
    let ephemeral = P256.KeyAgreement.PrivateKey()
    let secret = try ephemeral.sharedSecretFromKeyAgreement(with: recipient.publicKey)
    let box = try AES.GCM.seal(plaintext, using: encryptionKey(secret))
    guard let ciphertext = box.combined else { throw VaultError.invalidInput }
    return try JSONEncoder().encode(Envelope(
        wrappedPrivateKey: recipient.dataRepresentation,
        ephemeralPublicKey: ephemeral.publicKey.x963Representation,
        ciphertext: ciphertext
    ))
}

private func open(_ encoded: Data) throws -> Data {
    let envelope = try JSONDecoder().decode(Envelope.self, from: encoded)
    let recipient = try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: envelope.wrappedPrivateKey)
    let ephemeral = try P256.KeyAgreement.PublicKey(x963Representation: envelope.ephemeralPublicKey)
    let secret = try recipient.sharedSecretFromKeyAgreement(with: ephemeral)
    let box = try AES.GCM.SealedBox(combined: envelope.ciphertext)
    return try AES.GCM.open(box, using: encryptionKey(secret))
}

guard SecureEnclave.isAvailable else { exit(2) }
do {
    let input = try FileHandle.standardInput.readToEnd() ?? Data()
    guard !input.isEmpty, CommandLine.arguments.count == 2 else { throw VaultError.invalidInput }
    let output: Data
    switch CommandLine.arguments[1] {
    case "seal":
        guard input.count <= 512 else { throw VaultError.invalidInput }
        output = try seal(input)
    case "open":
        guard input.count <= 8192 else { throw VaultError.invalidInput }
        output = try open(input)
    default:
        throw VaultError.invalidInput
    }
    try FileHandle.standardOutput.write(contentsOf: output)
} catch {
    exit(1)
}

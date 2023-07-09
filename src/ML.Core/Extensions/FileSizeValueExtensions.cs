using ML.Core.Models;

namespace ML.Core.Extensions;

/// <summary>
/// Extensions for <see cref="FileSizeValue"/>
/// </summary>
public static class FileSizeValueExtensions
{
    /// <summary>
    /// Calculate pretty-size parameters
    /// </summary>
    /// <param name="fileSizeValue"></param>
    public static void GetPrettySize(this FileSizeValue fileSizeValue)
    {
        while (fileSizeValue.Value >= 1024 && fileSizeValue.Index < ProjectTools.SizeArray.Length)
        {
            fileSizeValue.Value /= 1024;
            fileSizeValue.Index++;
        }
    }

    /// <summary>
    /// Get pretty size string
    /// </summary>
    /// <param name="fileSizeValue"></param>
    /// <returns></returns>
    public static string GetPrettyString(this FileSizeValue fileSizeValue)
    {
        return $"{fileSizeValue.Value:F} {ProjectTools.SizeArray[fileSizeValue.Index]}";
    }
}